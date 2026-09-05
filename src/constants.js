require("dotenv").config();

const BASE_URL = process.env.BASE_URL;

const PROJECT_LIST_URL =
    BASE_URL +
    "/projects/services/manageProjectsListing/projectsListByType?projectType=APPLICATION";

const PREVIEW_URL =
    BASE_URL +
    "/studio/services/projects/${studioProjectId}/deployment/inplaceDeploy";

const GENERATED_APP_URL =
    BASE_URL +
    "/studio/services/projects/${studioProjectId}/resources/content/project/generated-rn-app";

const PROJECT_BASE_URL =
    BASE_URL +
    "/studio/services/projects/${studioProjectId}/resources/content/project";

const COMMAND_URL =
    "https://${previewUrl}/services/myJava/executeCommand?command=${command}";

const BUILD_LOGS_URL =
    BASE_URL +
    "/studio/services/studio/logs/react-native/${lines}";

const PROJECT_DELETE_URL =
    BASE_URL +
    "/projects/services/ednservices/rest/projects/${projectId}?deprecateArtifacts=${deprecateArtifacts}";

const PROJECT_INFO_URL =
    BASE_URL +
    "/projects/services/manageProjectsListing/projectInfo?projectId=${projectId}&studioProjectId=${studioProjectId}";

const NODE_API_SERVER_LOCAL_PATH = process.env.NODE_API_SERVER_LOCAL_PATH;
const METRO_LOCAL_PATH = process.env.METRO_LOCAL_PATH;
const METRO_CONFIG_LOCAL_PATH = process.env.METRO_CONFIG_LOCAL_PATH;
const ESBUILD_SCRIPT_LOCAL_PATH = process.env.ESBUILD_SCRIPT_LOCAL_PATH;
const RN_PREVIEW_BUILDER_LOCAL_PATH = process.env.RN_PREVIEW_BUILDER_LOCAL_PATH;
const CODEGEN_BUILD_LOCAL_PATH = process.env.CODEGEN_BUILD_LOCAL_PATH;

const CONTAINER_PROJECT_PATH = process.env.CONTAINER_PROJECT_PATH;
const CONTAINER_SERVER_PATH = process.env.CONTAINER_SERVER_PATH;
const CONTAINER_CODEGEN_TEMPLATES_PATH =
    process.env.CONTAINER_CODEGEN_TEMPLATES_PATH;

const NGINX_LOCAL_PATH = process.env.NGINX_LOCAL_PATH;
const CONTAINER_NGINX_CONF = process.env.CONTAINER_NGINX_CONF;
const CONTAINER_NGINX_DEFAULT_CONF = process.env.CONTAINER_NGINX_DEFAULT_CONF;

module.exports = {
    BASE_URL,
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
    ESBUILD_SCRIPT_LOCAL_PATH,
    RN_PREVIEW_BUILDER_LOCAL_PATH,
    CODEGEN_BUILD_LOCAL_PATH,
    CONTAINER_PROJECT_PATH,
    CONTAINER_SERVER_PATH,
    CONTAINER_CODEGEN_TEMPLATES_PATH,
    NGINX_LOCAL_PATH,
    CONTAINER_NGINX_CONF,
    CONTAINER_NGINX_DEFAULT_CONF,
};
