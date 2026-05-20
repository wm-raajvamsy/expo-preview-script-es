require("dotenv").config();
const ExpoPreviewCLI = require("./expo-cli");

const authCode = process.argv[2] || process.env.TOKEN;
const projectName = process.argv[3] || process.env.PROJECT;
const interval = parseInt(process.argv[4] || "10", 10) * 1000;

if (!authCode || !projectName) {
    console.error("Usage: node src/logs.js [token] [project] [interval_seconds]");
    console.error("       or set TOKEN, PROJECT in .env");
    process.exit(1);
}

(async () => {
    const expo = new ExpoPreviewCLI(authCode);
    await expo.openProject(projectName);

    console.log(`Polling build logs every ${interval / 1000}s (Ctrl+C to stop)\n`);

    const poll = async () => {
        try {
            await expo.getBuildLogs();
        } catch (e) {
            console.error("Log poll error:", e.message);
        }
    };

    await poll();
    setInterval(poll, interval);
})().catch((err) => {
    console.error("Failed:", err.message);
    process.exit(1);
});
