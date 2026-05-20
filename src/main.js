const ExpoPreviewCLI = require("./expo-cli");

const authCode = process.argv[2] || process.env.TOKEN;
const projectName = process.argv[3] || process.env.PROJECT;
const previewUrl = process.argv[4] || process.env.PREVIEW_URL;

if (!authCode || !projectName || !previewUrl) {
    console.error("Usage: node src/main.js <auth_code> <project_name> <preview_url>");
    console.error("       or set TOKEN, PROJECT, PREVIEW_URL in .env");
    process.exit(1);
}

(async () => {
    const expo = new ExpoPreviewCLI(authCode);

    await expo.openProject(projectName);
    expo.previewUrl = previewUrl;
    // await expo.syncLocalRepo();
    // await expo.copyMetroToContainer();
    // await expo.syncNginxConfigs();
    // await expo.syncPreviewBuilder();
    // await expo.syncCodegen();
    // await expo.createFolder("_sync");
    // await expo.createFolder("_sync/shell");
    // await expo.syncFile("src/templates/container-shell.js", "_sync/shell/container-shell.js");
    await expo.syncFile("src/templates/ui-build.js", "ui-build.js");
    // await expo.syncNginxConfigs();
    await expo.deployProject();

})().catch((err) => {
    console.error("Script failed:", err.message);
    process.exit(1);
});
