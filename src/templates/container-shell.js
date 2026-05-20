/**
 * WebSocket Shell Server — runs inside the container.
 * Zero dependencies, pure Node.js.
 *
 * Spawns /bin/bash per WebSocket connection and streams I/O.
 * Also exposes GET /health for liveness checks.
 *
 * Start:  node container-shell.js
 * Port:   env SHELL_PORT or 9876
 */

const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = parseInt(process.env.SHELL_PORT || '9876', 10);

// ── WebSocket helpers (RFC 6455) ────────────────────────────────────────────

function computeAcceptKey(clientKey) {
    return crypto
        .createHash('sha1')
        .update(clientKey + '258EAFA5-E914-47DA-95CA-5AB5DC799C07')
        .digest('base64');
}

function encodeFrame(data, opcode) {
    opcode = opcode || 0x01;
    var payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    var len = payload.length;
    var header;

    if (len < 126) {
        header = Buffer.alloc(2);
        header[0] = 0x80 | opcode;
        header[1] = len;
    } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x80 | opcode;
        header[1] = 126;
        header.writeUInt16BE(len, 2);
    } else {
        header = Buffer.alloc(10);
        header[0] = 0x80 | opcode;
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([header, payload]);
}

function parseFrames(buffer) {
    var frames = [];
    var offset = 0;

    while (offset < buffer.length) {
        if (buffer.length - offset < 2) break;

        var opcode = buffer[offset] & 0x0f;
        var masked = (buffer[offset + 1] & 0x80) !== 0;
        var payloadLen = buffer[offset + 1] & 0x7f;
        var headerLen = 2;

        if (payloadLen === 126) {
            if (buffer.length - offset < 4) break;
            payloadLen = buffer.readUInt16BE(offset + 2);
            headerLen = 4;
        } else if (payloadLen === 127) {
            if (buffer.length - offset < 10) break;
            payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
            headerLen = 10;
        }

        if (masked) headerLen += 4;
        if (buffer.length - offset < headerLen + payloadLen) break;

        var payload = Buffer.from(buffer.slice(offset + headerLen, offset + headerLen + payloadLen));
        if (masked) {
            var maskKey = buffer.slice(offset + headerLen - 4, offset + headerLen);
            for (var i = 0; i < payload.length; i++) {
                payload[i] ^= maskKey[i % 4];
            }
        }

        frames.push({ opcode: opcode, payload: payload });
        offset += headerLen + payloadLen;
    }

    return { frames: frames, remaining: buffer.slice(offset) };
}

// ── HTTP server + WebSocket upgrade ─────────────────────────────────────────

var server = http.createServer(function (req, res) {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', pid: process.pid, uptime: process.uptime() }));
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Container shell server. Connect via WebSocket.\n');
});

server.on('upgrade', function (req, socket) {
    var key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }

    socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Accept: ' + computeAcceptKey(key) + '\r\n' +
        '\r\n'
    );

    var shell = spawn('/bin/bash', ['--login', '-i'], {
        env: Object.assign({}, process.env, {
            TERM: 'xterm-256color',
            HOME: process.env.HOME || '/root',
        }),
        cwd: process.env.HOME || '/root',
    });

    console.log('[' + new Date().toISOString() + '] shell pid=' + shell.pid);

    function sendWs(data) {
        try {
            if (!socket.destroyed) socket.write(encodeFrame(data));
        } catch (_) {}
    }

    shell.stdout.on('data', sendWs);
    shell.stderr.on('data', sendWs);

    var buf = Buffer.alloc(0);
    socket.on('data', function (chunk) {
        buf = Buffer.concat([buf, chunk]);
        var result = parseFrames(buf);
        buf = result.remaining;

        for (var i = 0; i < result.frames.length; i++) {
            var frame = result.frames[i];
            if (frame.opcode === 0x01 || frame.opcode === 0x02) {
                if (!shell.killed) shell.stdin.write(frame.payload);
            } else if (frame.opcode === 0x08) {
                shell.kill('SIGTERM');
                try { socket.write(encodeFrame(Buffer.alloc(0), 0x08)); } catch (_) {}
                socket.end();
                return;
            } else if (frame.opcode === 0x09) {
                try { socket.write(encodeFrame(frame.payload, 0x0a)); } catch (_) {}
            }
        }
    });

    shell.on('exit', function (code) {
        console.log('[' + new Date().toISOString() + '] shell exited code=' + code);
        sendWs('\r\n[shell exited ' + (code || 0) + ']\r\n');
        try { socket.write(encodeFrame(Buffer.alloc(0), 0x08)); } catch (_) {}
        socket.end();
    });

    socket.on('error', function () { if (!shell.killed) shell.kill(); });
    socket.on('close', function () { if (!shell.killed) shell.kill(); });
});

process.on('uncaughtException', function (err) {
    console.error('[' + new Date().toISOString() + '] uncaught: ' + err.message);
});

server.listen(PORT, '0.0.0.0', function () {
    console.log('Shell server listening on port ' + PORT);
});
