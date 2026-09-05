const https = require("https");
const fs = require("fs");
const nodePath = require("path");
const request = require("./template");
const {
    PROJECT_LIST_URL,
    PREVIEW_URL,
    GENERATED_APP_URL,
    PROJECT_BASE_URL,
    COMMAND_URL,
    BUILD_LOGS_URL,
    PROJECT_DELETE_URL,
    PROJECT_INFO_URL,
    NODE_API_SERVER_LOCAL_PATH,
    METRO_LOCAL_PATH,
    METRO_CONFIG_LOCAL_PATH,
    CONTAINER_PROJECT_PATH,
    CONTAINER_SERVER_PATH,
    CONTAINER_CODEGEN_TEMPLATES_PATH,
    RN_PREVIEW_BUILDER_LOCAL_PATH,
    CODEGEN_BUILD_LOCAL_PATH,
    NGINX_LOCAL_PATH,
    CONTAINER_NGINX_CONF,
    CONTAINER_NGINX_DEFAULT_CONF,
} = require("./constants");

function decodeHtmlEntities(str) {
    let prev;
    do {
        prev = str;
        str = str
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"')
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&#39;/g, "'");
    } while (str !== prev);
    return str;
}

function formatOutput(str) {
    return decodeHtmlEntities(str)
        .replace(/\\n/g, "\n")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"')
        .replace(/^"|"$/g, "");
}

class ExpoPreviewCLI {
    constructor(authCode) {
        this.authCode = authCode;
        this.studioProjectId = "";
        this.projectId = "";
        this.previewUrl = "";
    }

    get baseUrl() {
        return PROJECT_BASE_URL.replace("${studioProjectId}", this.studioProjectId);
    }

    async listProjects() {
        const url = new URL(PROJECT_LIST_URL);
        const response = await this._get(url.hostname, url.pathname + url.search);
        return JSON.parse(response.body);
    }

    async openProject(projectName) {
        const projects = await this.listProjects();
        const project = projects.find((p) => p.name === projectName);
        if (!project) {
            throw new Error(`Project "${projectName}" not found`);
        }
        this.studioProjectId = project.studioProjectId;
        this.projectId = project.projectId;
        console.log("Studio project ID:", this.studioProjectId);
        console.log("Project ID:", this.projectId);
        return project;
    }

    async getProjectInfo(projectId, studioProjectId) {
        const url = new URL(
            PROJECT_INFO_URL
                .replace("${projectId}", projectId)
                .replace("${studioProjectId}", studioProjectId)
        );
        const response = await this._get(url.hostname, url.pathname + url.search);
        return JSON.parse(response.body);
    }

    async deployProject() {
        console.log("Deploying project...");
        const path = new URL(
            PREVIEW_URL.replace("${studioProjectId}", this.studioProjectId)
        ).pathname;
        const response = await request("POST", path, this.authCode, this.studioProjectId);
        const data = JSON.parse(response.body);
        this.previewUrl = data.result;
        console.log("Preview URL:", this.previewUrl);
        return response;
    }

    async runProject(clearPreview = false) {
        if (!this.studioProjectId) {
            console.error("No project open. Call openProject() first.");
            return false;
        }

        const timeout = clearPreview ? 10 * 60 * 1000 : 5 * 60 * 1000;

        const commandInterval = setInterval(async () => {
            await this.runCommands(
                'echo "Used: $(awk \'{print $1/1024/1024}\' /sys/fs/cgroup/memory.current) MB / Limit: $(awk \'{print $1/1024/1024}\' /sys/fs/cgroup/memory.max) MB"'
            );
        }, 5000);

        try {
            if (clearPreview) {
                const delPath = new URL(
                    GENERATED_APP_URL.replace("${studioProjectId}", this.studioProjectId)
                ).pathname;
                const delResponse = await request(
                    "DELETE",
                    delPath,
                    this.authCode,
                    this.studioProjectId
                );
                if (delResponse.status === 200) {
                    console.log("Generated app deleted successfully");
                } else if (delResponse.status === 404) {
                    console.log("Generated app not found, skipping deletion");
                } else {
                    console.warn("Generated app deletion returned:", delResponse.status);
                }
            }

            await this.deployProject();

            console.log("Polling preview URL until ready...");
            const previewStartTime = Date.now();
            const ready = await this._pollPreview(timeout);
            const elapsed = ((Date.now() - previewStartTime) / 1000).toFixed(1);

            if (ready) {
                console.log(`Page is Ready - ${elapsed} seconds`);
            } else {
                console.log(`Preview timed out after ${elapsed} seconds`);
            }
            return ready;
        } finally {
            clearInterval(commandInterval);
        }
    }

    async runCommands(command) {
        if (!this.previewUrl) {
            console.error("No preview URL. Call deployProject() first.");
            return;
        }
        const barePreviewUrl = this.previewUrl.replace(/^https?:\/\//, "");
        const url = COMMAND_URL
            .replace("${previewUrl}", barePreviewUrl)
            .replace("${command}", encodeURIComponent(command));
        const parsed = new URL(url);

        console.log(`\n$ ${command}`);

        const response = await this._get(parsed.hostname, parsed.pathname + parsed.search, {
            accept: "application/json",
            skipSecurity: "true",
            "Content-Type": "application/json",
        });

        try {
            const json = JSON.parse(response.body);
            const raw = json.result ?? json.output ?? json.message ?? response.body;
            const output = formatOutput(raw);
            process.stdout.write(output);
            if (!output.endsWith("\n")) process.stdout.write("\n");
        } catch {
            process.stdout.write(formatOutput(response.body) + "\n");
        }

        return response;
    }

    // --- Project management ---

    async deleteProject(projectId, deprecateArtifacts = false) {
        const url = new URL(
            PROJECT_DELETE_URL
                .replace("${projectId}", projectId)
                .replace("${deprecateArtifacts}", String(deprecateArtifacts))
        );
        console.log(`Deleting project ${projectId} (deprecateArtifacts=${deprecateArtifacts})...`);
        const response = await this._delete(url.hostname, url.pathname + url.search);
        if (response.status === 200) {
            console.log("Project deleted successfully");
        } else {
            console.warn("Project deletion returned:", response.status, response.body);
        }
        return response;
    }

    // --- Studio file operations ---

    async createFolder(folderName) {
        const path = new URL(`${this.baseUrl}/${folderName}`).pathname;
        await request("PUT", path, this.authCode, this.studioProjectId);
    }

    async getFile(filePath, { silent = false } = {}) {
        const path = new URL(`${this.baseUrl}/${filePath}`).pathname;
        return await request("GET", path, this.authCode, this.studioProjectId, {}, null, { silent });
    }

    async deleteFile(filePath) {
        const path = new URL(`${this.baseUrl}/${filePath}`).pathname;
        await request("DELETE", path, this.authCode, this.studioProjectId);
    }

    async uploadFile(filePath, content) {
        const boundary = "----WebKitFormBoundaryGqyAToNWyB2wEqMU";
        const filename = nodePath.basename(filePath);
        const folderPath = nodePath.dirname(filePath);
        const remotePath = new URL(`${this.baseUrl}/${folderPath}`).pathname;

        const body = [
            `--${boundary}\r\n`,
            `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n`,
            `Content-Type: text/javascript\r\n`,
            `\r\n`,
            content,
            `\r\n--${boundary}--\r\n`,
        ].join("");

        await request("POST", remotePath, this.authCode, this.studioProjectId, {
            "content-type": `multipart/form-data; boundary=${boundary}`,
        }, body);
    }

    async syncFolder(localPath, remoteFolderName) {
        const walk = (dir, baseDir = dir) => {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            let results = [];
            for (const entry of entries) {
                const fullPath = nodePath.join(dir, entry.name);
                const relativePath = nodePath.relative(baseDir, fullPath);
                if (entry.isDirectory()) {
                    results.push({ type: "dir", relativePath });
                    results = results.concat(walk(fullPath, baseDir));
                } else {
                    results.push({ type: "file", relativePath, fullPath });
                }
            }
            return results;
        };

        const entries = walk(localPath);

        console.log(`Syncing ${localPath} → remote ${remoteFolderName}/`);

        await this.createFolder(remoteFolderName);

        for (const entry of entries.filter((e) => e.type === "dir")) {
            console.log(`  [dir]  ${remoteFolderName}/${entry.relativePath}`);
            await this.createFolder(`${remoteFolderName}/${entry.relativePath}`);
        }

        for (const entry of entries.filter((e) => e.type === "file")) {
            console.log(`  [file] ${remoteFolderName}/${entry.relativePath}`);
            const content = fs.readFileSync(entry.fullPath, "utf8");
            await this.uploadFile(`${remoteFolderName}/${entry.relativePath}`, content);
        }

        console.log(`Sync complete: ${remoteFolderName}/`);
    }

    async syncFile(localFilePath, remoteFilePath) {
        console.log(`Uploading ${localFilePath} → remote ${remoteFilePath}`);
        const content = fs.readFileSync(localFilePath, "utf8");
        await this.uploadFile(remoteFilePath, content);
        console.log(`Uploaded: ${remoteFilePath}`);
    }

    async syncLocalRepo() {
        await this.syncFolder(METRO_LOCAL_PATH, "metro");
        await this.syncFile(METRO_CONFIG_LOCAL_PATH, "metro.config.js");
    }

    async syncPreviewBuilder() {
        await this.syncFolder(RN_PREVIEW_BUILDER_LOCAL_PATH, "_sync/api-server");
    }

    async syncCodegen() {
        const base = CODEGEN_BUILD_LOCAL_PATH;
        await this.syncFolder(`${base}/src/templates/project/esbuild`, "_sync/codegen/src/templates/project/esbuild");
        await this.syncFolder(`${base}/src/templates/project/metro`, "_sync/codegen/src/templates/project/metro");
        await this.syncFile(`${base}/src/templates/project/metro.config.js`, "_sync/codegen/src/templates/project/metro.config.js");
        await this.syncFile(`${base}/command.js`, "_sync/codegen/command.js");
    }

    async copyRepoToServer() {
        const projectDir = CONTAINER_PROJECT_PATH.replace("${studioProjectId}", this.studioProjectId);
        await this.runCommands(`cp -r ${projectDir}/node-api-server/* ${CONTAINER_SERVER_PATH}/`);
        console.log(`Copied node-api-server/* → ${CONTAINER_SERVER_PATH}/`);
    }

    async syncNginxConfigs() {
        await this.syncFolder(NGINX_LOCAL_PATH, "_sync/nginx");
    }

    async copyMetroToContainer() {
        const projectDir = CONTAINER_PROJECT_PATH.replace("${studioProjectId}", this.studioProjectId);
        await this.runCommands(
            `cp -r ${projectDir}/metro ${CONTAINER_CODEGEN_TEMPLATES_PATH}/ && ` +
            `cp ${projectDir}/metro.config.js ${CONTAINER_CODEGEN_TEMPLATES_PATH}/`
        );
        console.log(`Copied metro/ and metro.config.js → ${CONTAINER_CODEGEN_TEMPLATES_PATH}/`);
    }

    async getRawLogLines(lines = 2000) {
        const url = new URL(BUILD_LOGS_URL.replace("${lines}", lines));
        const response = await request("GET", url.pathname, this.authCode, this.studioProjectId, {}, null, { silent: true });
        const { result } = JSON.parse(response.body);
        return result.split("\n"); // raw lines — timestamps preserved for callers that need them
    }

    async getBuildLogs(lines = 1000) {
        const rawLines = await this.getRawLogLines(lines);
        const stripTimestamp = line => line.replace(/^\d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2},\d{3}\s+-\S+\s+(?:\S+\s+)?- /, "");
        const stripAnsi = line => line.replace(/\x1b\[[0-9;]*m/g, "");
        const allLines = rawLines.map(stripTimestamp);
        const marker = "-------******* Good to Go with your Node Version:";
        let lastIdx = -1;
        for (let i = allLines.length - 1; i >= 0; i--) {
            if (stripAnsi(allLines[i]).includes(marker)) { lastIdx = i; break; }
        }
        const output = (lastIdx >= 0 ? allLines.slice(lastIdx) : allLines).join("\n");
        console.log(output);
        return output;
    }

    async triggerBuild() {
        const targetFile = "src/main/webapp/app.js";
        console.log("Triggering build...");
        const response = await this.getFile(targetFile, { silent: true });
        const content = response.body;
        const tweaked = content.endsWith(" ") ? content.trimEnd() : content + " ";
        await this.uploadFile(targetFile, tweaked);
        console.log("Build triggered (touched " + targetFile + ")");
    }

    // --- Internals ---

    _get(hostname, path, headers = {}) {
        const mergedHeaders = {
            accept: "application/json, text/plain, */*",
            cookie: `auth_cookie=${this.authCode}`,
            ...headers,
        };

        return new Promise((resolve, reject) => {
            const req = https.request(
                { hostname, path, method: "GET", headers: mergedHeaders },
                (res) => {
                    let data = "";
                    res.on("data", (chunk) => (data += chunk));
                    res.on("end", () => resolve({ status: res.statusCode, body: data }));
                }
            );
            req.on("error", reject);
            req.end();
        });
    }

    _delete(hostname, path, headers = {}) {
        const mergedHeaders = {
            accept: "application/json, text/plain, */*",
            "content-type": "application/json",
            cookie: `auth_cookie=${this.authCode}`,
            ...headers,
        };

        return new Promise((resolve, reject) => {
            const req = https.request(
                { hostname, path, method: "DELETE", headers: mergedHeaders },
                (res) => {
                    let data = "";
                    res.on("data", (chunk) => (data += chunk));
                    res.on("end", () => resolve({ status: res.statusCode, body: data }));
                }
            );
            req.on("error", reject);
            req.end();
        });
    }

    _pollPreview(timeout) {
        const parsed = new URL("http:" + this.previewUrl + "/");
        const deadline = Date.now() + timeout;

        return new Promise((resolve) => {
            const check = () => {
                if (Date.now() > deadline) return resolve(false);

                const req = https.request(
                    { hostname: parsed.hostname, path: parsed.pathname, method: "GET" },
                    (res) => {
                        if (res.statusCode === 200) return resolve(true);
                        setTimeout(check, 3000);
                    }
                );
                req.on("error", () => setTimeout(check, 3000));
                req.end();
            };
            check();
        });
    }
}

module.exports = ExpoPreviewCLI;
