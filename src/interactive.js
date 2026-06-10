require("dotenv").config();
const readline = require("readline");
const fs = require("fs");
const ExpoPreviewCLI = require("./expo-cli");

const authCode = process.argv[2] || process.env.TOKEN;
const projectName = process.argv[3] || process.env.PROJECT;
const previewUrl = process.argv[4] || process.env.PREVIEW_URL;

if (!authCode || !projectName) {
    console.error("Usage: node src/interactive.js <auth_code> <project_name> [preview_url]");
    console.error("       or set TOKEN, PROJECT[, PREVIEW_URL] in .env");
    process.exit(1);
}

const C = {
    reset: "\x1b[0m",
    dim: "\x1b[2m",
    bold: "\x1b[1m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    cyan: "\x1b[36m",
    red: "\x1b[31m",
};

const TEMPLATE_PATH = "src/templates/shell/ui-build.js";
const BACKUP_PATH = "out/ui-build.backup.js";
const LOG_POLL_INTERVAL_MS = 2000;
const LOG_POLL_TIMEOUT_MS = 30000;

// Embed the user command into the executeSyncCmd() stub in ui-build.js
function injectCommand(template, cmd) {
    return template.replace(
        "executeSyncCmd()",
        `executeSyncCmd(${JSON.stringify(cmd)}, undefined, 'CMD: ')`
    );
}

const TIMESTAMP_RE = /^(\d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2}),(\d{3})/;
const STRIP_TIMESTAMP_RE = /^\d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2},\d{3}\s+-\S+\s+(?:\S+\s+)?- /;

function parseLineTimestamp(line) {
    const m = line.match(TIMESTAMP_RE);
    if (!m) return null;
    return new Date(m[1]).getTime() + parseInt(m[2], 10);
}

function lastServerTimestamp(rawLines) {
    for (let i = rawLines.length - 1; i >= 0; i--) {
        const ts = parseLineTimestamp(rawLines[i]);
        if (ts !== null) return ts;
    }
    return 0;
}

// Poll showing only lines whose server timestamp is after afterTs, stop when command marker appears
async function pollLogs(expo, cmd, afterTs) {
    const deadline = Date.now() + LOG_POLL_TIMEOUT_MS;
    const marker = `Current running cmd: ${cmd}`;
    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, LOG_POLL_INTERVAL_MS));
        try {
            const rawLines = await expo.getRawLogLines();
            const newLines = rawLines
                .filter(line => { const ts = parseLineTimestamp(line); return ts !== null && ts > afterTs; })
                .map(line => line.replace(STRIP_TIMESTAMP_RE, ""));
            if (newLines.length > 0) process.stdout.write(newLines.join("\n") + "\n");
            if (newLines.some(l => l.includes(marker))) break;
        } catch (e) {
            console.error(C.red + "Log poll error: " + e.message + C.reset);
        }
    }
}

(async () => {
    const expo = new ExpoPreviewCLI(authCode);
    await expo.openProject(projectName);

    if (previewUrl) {
        expo.previewUrl = previewUrl;
        console.log(C.dim + "[interactive] Using existing preview URL." + C.reset);
    } else {
        console.log(C.dim + "[interactive] Syncing ui-build.js and deploying..." + C.reset);
        await expo.syncFile(TEMPLATE_PATH, "ui-build.js");
        await expo.deployProject();
    }

    const template = fs.readFileSync(TEMPLATE_PATH, "utf8");

    console.log(C.bold + C.green + "\n[interactive] Ready — " + projectName + C.reset);
    console.log(C.dim + "Commands run via executeSyncCmd in ui-build.js." + C.reset);
    console.log(C.dim + "Special: logs, backup, restore, exit." + C.reset + "\n");

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: C.cyan + "$ " + C.reset,
        terminal: true,
    });

    rl.prompt();

    rl.on("line", async (line) => {
        const cmd = line.trim();
        if (!cmd) { rl.prompt(); return; }

        if (cmd === "exit" || cmd === "quit") {
            console.log(C.dim + "Goodbye." + C.reset);
            process.exit(0);
        }

        if (cmd === "logs") {
            rl.pause();
            try {
                await expo.getBuildLogs();
            } catch (e) {
                console.error(C.red + "Log error: " + e.message + C.reset);
            }
            rl.resume();
            rl.prompt();
            return;
        }

        if (cmd === "backup") {
            rl.pause();
            try {
                const response = await expo.getFile("ui-build.js");
                fs.mkdirSync("out", { recursive: true });
                fs.writeFileSync(BACKUP_PATH, response.body, "utf8");
                console.log(C.green + `[backup] Saved to ${BACKUP_PATH} (${response.body.length} bytes)` + C.reset);
            } catch (e) {
                console.error(C.red + "Backup error: " + e.message + C.reset);
            }
            rl.resume();
            rl.prompt();
            return;
        }

        if (cmd === "restore") {
            rl.pause();
            try {
                if (!fs.existsSync(BACKUP_PATH)) {
                    console.error(C.yellow + "[restore] No backup found. Run 'backup' first." + C.reset);
                } else {
                    const content = fs.readFileSync(BACKUP_PATH, "utf8");
                    await expo.uploadFile("ui-build.js", content);
                    await expo.deployProject();
                    console.log(C.green + `[restore] Restored ${BACKUP_PATH} → container ui-build.js` + C.reset);
                }
            } catch (e) {
                console.error(C.red + "Restore error: " + e.message + C.reset);
            }
            rl.resume();
            rl.prompt();
            return;
        }

        rl.pause();
        try {
            // Inject command into executeSyncCmd(), sync the patched file, deploy, then tail logs
            console.log(C.dim + `[interactive] Injecting command → ui-build.js → container...` + C.reset);
            const afterTs = lastServerTimestamp(await expo.getRawLogLines());
            const patched = injectCommand(template, cmd);
            await expo.uploadFile("ui-build.js", patched);
            await expo.deployProject();
            console.log(C.dim + "[interactive] Polling build logs..." + C.reset);
            await pollLogs(expo, cmd, afterTs);
        } catch (e) {
            console.error(C.red + "Error: " + e.message + C.reset);
        }
        rl.resume();
        rl.prompt();
    });

    rl.on("close", () => {
        console.log(C.dim + "\n[interactive] Session ended." + C.reset);
        process.exit(0);
    });
})().catch((err) => {
    console.error("Script failed:", err.message);
    process.exit(1);
});
