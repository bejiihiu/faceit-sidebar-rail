// Publish the Edge ZIP via the Microsoft Edge Add-ons (Update) API.
// Verified against Microsoft Learn (docs/automation.md cites the pages):
// the current auth is v1.1 - `Authorization: ApiKey <key>` plus
// `X-ClientID: <client id>` on every call (EDGE_API_BASE below).
// The older v1 flow
// (client-credentials OAuth grant, Bearer header) is kept as a legacy
// mode selected by setting EDGE_TENANT_ID; Microsoft documents v1
// support as ended 2024-12-31, so ApiKey mode is the default.
//
// There is no draft-create or metadata endpoint in this API: the package
// upload updates the existing draft submission of an already-published
// product, and publishing submits that draft for certification.
//   POST /v1/products/<id>/submissions/draft/package        raw zip body, application/zip -> 202 + Location(opId)
//   GET  /v1/products/<id>/submissions/draft/package/operations/<opId>
//   POST /v1/products/<id>/submissions                       JSON { notes } -> 202 + Location(opId)
//   GET  /v1/products/<id>/submissions/operations/<opId>
// Operation status field is one of InProgress | Succeeded | Failed.
// Credentials come from env only and never appear in URLs or logs.
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  PublishError,
  defaultSleep,
  excerpt,
  intEnv,
  invokedDirectly,
  isRecord,
  operationIdFromLocation,
  pollOperation,
  requireEnv,
  requestRaw,
  statusError,
} from "./publish-util.mjs";

export const EDGE_API_BASE = "https://api.addons.microsoftedge.microsoft.com";
export const EDGE_TOKEN_SCOPE =
  "https://api.addons.microsoftedge.microsoft.com/.default";
const EDGE_TOKEN_BASE = "https://login.microsoftonline.com";

const GUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export async function getEdgeAccessToken({
  fetchFn,
  tenantId,
  clientId,
  clientSecret,
}) {
  const doFetch = fetchFn ?? ((url, init) => fetch(url, init));
  const form = new URLSearchParams({
    client_id: clientId,
    scope: EDGE_TOKEN_SCOPE,
    client_secret: clientSecret,
    grant_type: "client_credentials",
  });
  const tokenUrl =
    EDGE_TOKEN_BASE + "/" + encodeURIComponent(tenantId) + "/oauth2/v2.0/token";
  const result = await requestRaw(
    doFetch,
    tokenUrl,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    },
    "Edge OAuth request",
  );
  if (
    !result.ok ||
    !isRecord(result.json) ||
    typeof result.json.access_token !== "string"
  ) {
    throw statusError("Edge OAuth request", result);
  }
  return result.json.access_token;
}

function operationFailure(label, payload) {
  const code =
    typeof payload.errorCode === "string" && payload.errorCode
      ? payload.errorCode
      : "unknown";
  const errors = Array.isArray(payload.errors) ? payload.errors : [];
  const detail =
    errors.length > 0
      ? errors
          .map((e) =>
            isRecord(e) ? (e.message ?? JSON.stringify(e)) : String(e),
          )
          .join("; ")
      : excerpt(JSON.stringify(payload));
  return `${label} failed (errorCode ${code}): ${excerpt(detail)}`;
}

export async function publishEdge(deps) {
  const {
    env = process.env,
    zipBytes,
    apiBase = env.EDGE_API_BASE?.trim() || EDGE_API_BASE,
    sleep = defaultSleep,
    nowMs = () => Date.now(),
    log = (message) => console.log(message),
    pollTimeoutMs = intEnv(env, "EDGE_POLL_TIMEOUT_MS", 600_000),
    pollIntervalMs = intEnv(env, "EDGE_POLL_INTERVAL_MS", 10_000),
    maxPollIntervalMs = intEnv(env, "EDGE_POLL_MAX_INTERVAL_MS", 60_000),
  } = deps;
  const fetchFn = deps.fetchFn ?? ((url, init) => fetch(url, init));
  const picked = requireEnv(env, [
    "EDGE_CLIENT_ID",
    "EDGE_CLIENT_SECRET",
    "EDGE_EXTENSION_ID",
  ]);
  const extensionId = (deps.extensionId ?? picked.EDGE_EXTENSION_ID).trim();
  if (!GUID_PATTERN.test(extensionId)) {
    throw new PublishError(
      `EDGE_EXTENSION_ID must be the Partner Center product GUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx), got "${extensionId}"`,
    );
  }
  if (!zipBytes || zipBytes.length === 0) {
    throw new PublishError("Edge publish needs a non-empty zip payload");
  }
  const notes =
    deps.notes ??
    env.EDGE_CERTIFICATION_NOTES?.trim() ??
    "Automated CI release. No new permissions.";
  const base = apiBase.replace(/\/$/, "");
  const productPath = `${base}/v1/products/${encodeURIComponent(extensionId)}`;

  const tenantId = env.EDGE_TENANT_ID?.trim() ?? "";
  let authHeaders;
  if (tenantId) {
    log(
      "Edge: EDGE_TENANT_ID is set - using the legacy v1 OAuth flow (Microsoft ended v1 support 2024-12-31; prefer ApiKey mode)",
    );
    const accessToken = await getEdgeAccessToken({
      fetchFn,
      tenantId,
      clientId: picked.EDGE_CLIENT_ID,
      clientSecret: picked.EDGE_CLIENT_SECRET,
    });
    authHeaders = { Authorization: `Bearer ${accessToken}` };
  } else {
    authHeaders = {
      Authorization: `ApiKey ${picked.EDGE_CLIENT_SECRET}`,
      "X-ClientID": picked.EDGE_CLIENT_ID,
    };
  }

  const poll = (label, url) =>
    pollOperation({
      label,
      fetchStatus: async () => {
        const result = await requestRaw(
          fetchFn,
          url,
          { method: "GET", headers: authHeaders },
          label,
        );
        if (!result.ok) throw statusError(label, result);
        return isRecord(result.json) ? result.json : {};
      },
      isSucceeded: (payload) => payload.status === "Succeeded",
      isFailed: (payload) => payload.status === "Failed",
      describeFailure: (payload) => operationFailure(label, payload),
      timeoutMs: pollTimeoutMs,
      initialIntervalMs: pollIntervalMs,
      maxIntervalMs: maxPollIntervalMs,
      sleep,
      now: nowMs,
      log,
    });

  // 1. upload the package into the existing draft submission (raw zip).
  const uploadResult = await requestRaw(
    fetchFn,
    `${productPath}/submissions/draft/package`,
    {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/zip" },
      body: zipBytes,
    },
    "Edge package upload",
  );
  if (uploadResult.status !== 202 && uploadResult.status !== 200) {
    throw statusError("Edge package upload", uploadResult);
  }
  const uploadOperationId = operationIdFromLocation(
    uploadResult.headers.get("Location"),
  );
  log(
    `Edge: package upload accepted (operation ${uploadOperationId}); polling`,
  );
  await poll(
    "Edge package upload",
    `${productPath}/submissions/draft/package/operations/${encodeURIComponent(uploadOperationId)}`,
  );
  log("Edge: package upload succeeded");

  // 2. publish the draft: POST creates the submission for certification.
  const publishResult = await requestRaw(
    fetchFn,
    `${productPath}/submissions`,
    {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ notes }),
    },
    "Edge publish submission",
  );
  if (publishResult.status !== 202 && publishResult.status !== 200) {
    throw statusError("Edge publish submission", publishResult);
  }
  const publishOperationId = operationIdFromLocation(
    publishResult.headers.get("Location"),
  );
  log(`Edge: publish accepted (operation ${publishOperationId}); polling`);
  const published = await poll(
    "Edge publish",
    `${productPath}/submissions/operations/${encodeURIComponent(publishOperationId)}`,
  );
  const publishMessage =
    typeof published.message === "string" ? published.message : null;
  log(`Edge: publish succeeded${publishMessage ? ` (${publishMessage})` : ""}`);
  return { uploadOperationId, publishOperationId, publishMessage };
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  const version = typeof pkg.version === "string" ? pkg.version : "";
  if (!version) throw new PublishError("package.json needs a version");
  const fileName = `faceit-sidebar-rail-${version}-edge.zip`;
  const zipBytes = await readFile(resolve(root, "release", fileName)).catch(
    () => {
      throw new PublishError(
        `missing ${fileName} in release/; run npm run package:edge first`,
      );
    },
  );
  await publishEdge({ env: process.env, zipBytes });
}

if (invokedDirectly(import.meta.url)) {
  await main();
}
