require("dotenv").config();
const fs = require("fs");
const path = require("path");
const ExpoPreviewCLI = require("./expo-cli");

const AUTH_COOKIE = process.env.TOKEN;
const PROJECT_NAME = process.env.PROJECT;

if (!AUTH_COOKIE || !PROJECT_NAME) {
    console.error("Missing required .env vars: TOKEN, PROJECT");
    process.exit(1);
}

const OUT_DIR = path.resolve(__dirname, "../out");
const OUT_FILE = path.join(OUT_DIR, "ui-build.js");

(async () => {
    const expo = new ExpoPreviewCLI(AUTH_COOKIE);
    await expo.openProject(PROJECT_NAME);

    const response = await expo.getFile("ui-build.js");
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(OUT_FILE, response.body, "utf8");
    console.log(`Written to ${OUT_FILE} (${response.body.length} bytes)`);
})().catch((err) => {
    console.error("Failed:", err.message);
    process.exit(1);
});
