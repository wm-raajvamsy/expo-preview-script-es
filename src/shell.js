/**
 * Interactive container shell client.
 *
 * Connects via WebSocket to the shell server running inside the main container
 * (deployed by ui-build.js during the build).
 *
 * Usage:
 *   npm run shell            # connect to container shell
 *
 * Reads PREVIEW_URL and TOKEN from .env.
 */

const https = require("https");
const http = require("http");
const crypto = require("crypto");

const previewUrl = process.env.PREVIEW_URL;
const token = process.env.TOKEN;

if (!previewUrl) {
    console.error("Set PREVIEW_URL in .env");
    process.exit(1);
}

const C = {
    reset: "\x1b[0m",
    dim: "\x1b[2m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    red: "\x1b[31m",
};

// ── WebSocket frame helpers (RFC 6455, client-side: frames MUST be masked) ──

function encodeClientFrame(data, opcode) {
    opcode = opcode || 0x01;
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const len = payload.length;
    const mask = crypto.randomBytes(4);
    let header;

    if (len < 126) {
        header = Buffer.alloc(6);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | len;
        mask.copy(header, 2);
    } else if (len < 65536) {
        header = Buffer.alloc(8);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(len, 2);
        mask.copy(header, 4);
    } else {
        header = Buffer.alloc(14);
        header[0] = 0x80 | opcode;
        header[1] = 0x80 | 127;
        header.writeBigUInt64BE(BigInt(len), 2);
        mask.copy(header, 10);
    }

    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];

    return Buffer.concat([header, masked]);
}

function parseServerFrames(buffer) {
    const frames = [];
    let offset = 0;

    while (offset < buffer.length) {
        if (buffer.length - offset < 2) break;

        const opcode = buffer[offset] & 0x0f;
        let payloadLen = buffer[offset + 1] & 0x7f;
        let headerLen = 2;

        if (payloadLen === 126) {
            if (buffer.length - offset < 4) break;
            payloadLen = buffer.readUInt16BE(offset + 2);
            headerLen = 4;
        } else if (payloadLen === 127) {
            if (buffer.length - offset < 10) break;
            payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
            headerLen = 10;
        }

        if (buffer.length - offset < headerLen + payloadLen) break;

        const payload = buffer.slice(offset + headerLen, offset + headerLen + payloadLen);
        frames.push({ opcode, payload });
        offset += headerLen + payloadLen;
    }

    return { frames, remaining: buffer.slice(offset) };
}

// ── WebSocket connect (raw https, zero deps) ───────────────────────────────

function wsConnect(url) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const isSecure = parsed.protocol === "wss:" || parsed.protocol === "https:";
        const transport = isSecure ? https : http;
        const defaultPort = isSecure ? 443 : 80;

        const key = crypto.randomBytes(16).toString("base64");

        const headers = {
            Connection: "Upgrade",
            Upgrade: "websocket",
            "Sec-WebSocket-Key": key,
            "Sec-WebSocket-Version": "13",
        };
        if (token) {
            headers.cookie = "auth_cookie=" + token;
        }

        const req = transport.request({
            hostname: parsed.hostname,
            port: parsed.port || defaultPort,
            path: parsed.pathname + (parsed.search || ""),
            method: "GET",
            headers,
        });

        req.setTimeout(15000, () => {
            req.destroy(new Error("WebSocket handshake timeout"));
        });

        req.on("upgrade", (_res, socket) => {
            resolve(socket);
        });

        req.on("response", (res) => {
            reject(new Error("Upgrade rejected — HTTP " + res.statusCode));
        });

        req.on("error", reject);
        req.end();
    });
}

// ── Diagnostics ─────────────────────────────────────────────────────────────

function httpProbe(url) {
    return new Promise((resolve) => {
        const parsed = new URL(url);
        const isSecure = parsed.protocol === "https:";
        const transport = isSecure ? https : http;
        const defaultPort = isSecure ? 443 : 80;

        const headers = { accept: "*/*" };
        if (token) headers.cookie = "auth_cookie=" + token;

        const req = transport.request({
            hostname: parsed.hostname,
            port: parsed.port || defaultPort,
            path: parsed.pathname,
            method: "GET",
            headers,
        }, (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode, body: body.slice(0, 500), headers: res.headers }));
        });
        req.setTimeout(10000, () => { req.destroy(); resolve({ status: 0, body: "timeout" }); });
        req.on("error", (e) => resolve({ status: 0, body: e.message }));
        req.end();
    });
}

// ── Interactive session ─────────────────────────────────────────────────────

async function run() {
    const isSecure = previewUrl.startsWith("https://") || !previewUrl.match(/^https?:\/\//);
    const bare = previewUrl.replace(/^https?:\/\//, "");
    const shellPath = "/build/shell";
    const httpScheme = isSecure ? "https" : "http";
    const wsScheme = isSecure ? "wss" : "ws";
    const httpUrl = httpScheme + "://" + bare + shellPath;
    const wsUrl = wsScheme + "://" + bare + shellPath;

    console.log(C.dim + "[shell] Probing " + httpUrl + C.reset);
    const probe = await httpProbe(httpUrl);
    console.log(C.dim + "[shell] HTTP probe: " + probe.status + " — " + probe.body.replace(/\n/g, " ").slice(0, 120) + C.reset);

    if (probe.status === 404) {
        console.error(C.red + "[shell] Path not routable (404). The platform proxy may not forward this path." + C.reset);
        console.error(C.dim + "Try checking: curl -sk " + httpUrl + C.reset);
        process.exit(1);
    }

    console.log(C.dim + "[shell] Connecting WebSocket to " + wsUrl + C.reset);

    let socket;
    try {
        socket = await wsConnect(wsUrl);
    } catch (e) {
        console.error(C.red + "[shell] WebSocket failed: " + e.message + C.reset);
        if (probe.status === 200) {
            console.error(C.yellow + "[shell] HTTP probe succeeded but WebSocket upgrade failed." + C.reset);
            console.error(C.yellow + "[shell] The platform proxy likely doesn't support WebSocket upgrades." + C.reset);
        }
        console.error(C.dim + "Deploy via main.js first, then retry." + C.reset);
        process.exit(1);
    }

    console.log(C.green + "[shell] Connected — interactive session" + C.reset);
    console.log(C.dim + "(Ctrl+] to disconnect)" + C.reset + "\n");

    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.resume();

    process.stdin.on("data", (data) => {
        if (data.length === 1 && data[0] === 0x1d) {
            socket.write(encodeClientFrame(Buffer.alloc(0), 0x08));
            cleanup();
            return;
        }
        try {
            socket.write(encodeClientFrame(data));
        } catch (_) {}
    });

    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        const { frames, remaining } = parseServerFrames(buf);
        buf = remaining;

        for (const frame of frames) {
            if (frame.opcode === 0x01 || frame.opcode === 0x02) {
                process.stdout.write(frame.payload);
            } else if (frame.opcode === 0x08) {
                cleanup();
                return;
            } else if (frame.opcode === 0x09) {
                try { socket.write(encodeClientFrame(frame.payload, 0x0a)); } catch (_) {}
            }
        }
    });

    function cleanup() {
        if (process.stdin.isTTY) process.stdin.setRawMode(false);
        process.stdin.pause();
        socket.destroy();
        console.log("\n" + C.dim + "[shell] Disconnected." + C.reset);
        process.exit(0);
    }

    socket.on("close", cleanup);
    socket.on("error", (e) => {
        console.error(C.red + "[shell] Socket error: " + e.message + C.reset);
        cleanup();
    });
}

run();
