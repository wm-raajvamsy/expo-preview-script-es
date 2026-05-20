const https = require("https");
const { BASE_URL } = require("./constants");

const hostname = new URL(BASE_URL).hostname;

function buildHeaders(authCode, projectId, extraHeaders = {}) {
    const cookieHeader = [
        "_ga_RTEJ3PWZP8=GS2.1.s1747715872$o1$g1$t1747715945$j60$l0$h0$d3JHKVg9shAkeHDkmj-OMickQldWSJX5Naw",
        "_ga=GA1.2.1408519067.1743580597",
        "mp_8fbdb5358074831613c8b47df9753d1f_mixpanel=%7B%22distinct_id%22%3A%221147060390414647399%22%2C%22%24device_id%22%3A%22bad6a79c-0328-45d0-bc6d-12e20eb6af7e%22%2C%22%24initial_referrer%22%3A%22%24direct%22%2C%22%24initial_referring_domain%22%3A%22%24direct%22%2C%22__mps%22%3A%7B%7D%2C%22__mpso%22%3A%7B%7D%2C%22__mpus%22%3A%7B%7D%2C%22__mpa%22%3A%7B%7D%2C%22__mpu%22%3A%7B%7D%2C%22__mpr%22%3A%5B%5D%2C%22__mpap%22%3A%5B%5D%2C%22%24user_id%22%3A%221147060390414647399%22%7D",
        "_gid=GA1.2.1156456592.1771144653",
        `auth_cookie=${authCode}`,
    ].join("; ");

    return {
        accept: "application/json, text/plain, */*",
        "accept-language": "en-US,en;q=0.9",
        cookie: cookieHeader,
        origin: BASE_URL,
        priority: "u=1, i",
        referer: `${BASE_URL}/s/files?project-id=${projectId}`,
        "sec-ch-ua": '"Not(A:Brand";v="8", "Chromium";v="144", "Google Chrome";v="144"',
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": '"macOS"',
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "same-origin",
        "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36",
        "x-requested-with": "XMLHttpRequest",
        ...extraHeaders,
    };
}

function request(method, path, authCode, projectId, extraHeaders = {}, body = null, { silent = false } = {}) {
    const headers = buildHeaders(authCode, projectId, extraHeaders);
    headers["content-length"] = body ? Buffer.byteLength(body).toString() : "0";

    return new Promise((resolve, reject) => {
        const req = https.request(
            { hostname, path, method, headers },
            (res) => {
                if (!silent) console.log(`[${method} ${path}] Status: ${res.statusCode}`);
                let data = "";
                res.on("data", (chunk) => (data += chunk));
                res.on("end", () => {
                    if (!silent) console.log("Response:", data || "(empty body)");
                    resolve({ status: res.statusCode, body: data });
                });
            }
        );

        req.on("error", (err) => {
            console.error(`[${method} ${path}] Failed:`, err.message);
            reject(err);
        });

        if (body) req.write(body);
        req.end();
    });
}

module.exports = request;
