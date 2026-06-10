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
const LOG_POLL_INTERVAL_MS = 2000;
const LOG_POLL_TIMEOUT_MS = 30000;

// Embed the user command into the executeSyncCmd() stub in ui-build.js
function injectCommand(template, cmd) {
    return template.replace(
        "executeSyncCmd()",
        `executeSyncCmd(${JSON.stringify(cmd)}, undefined, 'CMD: ')`
    );
}

// Poll until we see the command's output marker appear, then stop immediately
async function pollLogs(expo, cmd) {
    const deadline = Date.now() + LOG_POLL_TIMEOUT_MS;
    const marker = `Current running cmd: ${cmd}`;
    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, LOG_POLL_INTERVAL_MS));
        try {
            const output = await expo.getBuildLogs();
            if (output && output.includes(marker)) break;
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
    console.log(C.dim + "Commands run via executeSyncCmd in ui-build.js. Special: logs, exit." + C.reset + "\n");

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

        rl.pause();
        try {
            // Inject command into executeSyncCmd(), sync the patched file, deploy, then tail logs
            console.log(C.dim + `[interactive] Injecting command → ui-build.js → container...` + C.reset);
            const patched = injectCommand(template, cmd);
            await expo.uploadFile("ui-build.js", patched);
            await expo.deployProject();
            console.log(C.dim + "[interactive] Polling build logs..." + C.reset);
            await pollLogs(expo, cmd);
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
