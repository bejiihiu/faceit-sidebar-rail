// Publish the Firefox ZIP to Mozilla AMO via the v5 Submission API.
// Verified against the addons-server docs (docs/automation.md cites them):
//   POST /api/v5/addons/upload/                  multipart, field `upload` + channel=listed
//   GET  /api/v5/addons/upload/<uuid>/           poll processed/valid/validation
//   POST /api/v5/addons/addon/<guid>/versions/   JSON { upload: uuid } - this
//                                                creates the version AND submits
//                                                it for review (v5 has no separate
//                                                review-submit endpoint)
//   PUT  /api/v5/addons/addon/<guid>/            create-or-edit fallback, used
//                                                when the versions POST says the
//                                                add-on does not exist yet (404)
// Auth: HS256 JWT, iss = AMO API key, exp <= 5 minutes out, sent as
// `Authorization: JWT <jwt>`. Signed fresh per request because polling
// outlives any single JWT. Credentials come from env only, never logged.
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GECKO_ID } from "../targets.mjs";
import {
  PublishError,
  defaultSleep,
  excerpt,
  intEnv,
  invokedDirectly,
  isRecord,
  pollOperation,
  requireEnv,
  requestRaw,
  statusError,
} from "./publish-util.mjs";

export const AMO_API_BASE = "https://addons.mozilla.org/api/v5";
export const AMO_UPLOAD_FIELD = "upload";

function base64UrlJson(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function createAmoJwt({ issuer, signingKey, nowSeconds, jti }) {
  if (!issuer) throw new PublishError("AMO JWT issuer (iss) must not be empty");
  if (!signingKey)
    throw new PublishError(
      "AMO JWT signing key (the AMO_JWT_SECRET value) must not be empty",
    );
  const iat = nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = { iss: issuer, jti: jti ?? randomUUID(), iat, exp: iat + 60 };
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(payload)}`;
  const signature = createHmac("sha256", signingKey)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

function validationExcerpt(payload) {
  const validation = isRecord(payload) ? payload.validation : undefined;
  const source = validation ?? payload;
  return excerpt(JSON.stringify(source));
}

export async function publishFirefox(deps) {
  const {
    env = process.env,
    fileBytes,
    fileName = "faceit-sidebar-rail-firefox.zip",
    addonId = env.AMO_ADDON_ID?.trim() || GECKO_ID,
    apiBase = env.AMO_API_BASE?.trim() || AMO_API_BASE,
    sleep = defaultSleep,
    nowMs = () => Date.now(),
    log = (message) => console.log(message),
    pollTimeoutMs = intEnv(env, "AMO_POLL_TIMEOUT_MS", 600_000),
    pollIntervalMs = intEnv(env, "AMO_POLL_INTERVAL_MS", 10_000),
    maxPollIntervalMs = intEnv(env, "AMO_POLL_MAX_INTERVAL_MS", 60_000),
  } = deps;
  const fetchFn = deps.fetchFn ?? ((url, init) => fetch(url, init));
  const { AMO_JWT_ISSUER, AMO_JWT_SECRET } = requireEnv(env, [
    "AMO_JWT_ISSUER",
    "AMO_JWT_SECRET",
  ]);
  if (!fileBytes || fileBytes.length === 0) {
    throw new PublishError("Firefox publish needs a non-empty zip/xpi payload");
  }
  const base = apiBase.replace(/\/$/, "");
  const authHeaders = () => ({
    Authorization: `JWT ${createAmoJwt({
      issuer: AMO_JWT_ISSUER,
      signingKey: AMO_JWT_SECRET,
      nowSeconds: Math.floor(nowMs() / 1000),
    })}`,
  });

  // 1. upload the file for validation (multipart; the field really is
  //    called "upload" in the v5 API, not "file").
  const form = new FormData();
  form.append(
    AMO_UPLOAD_FIELD,
    new Blob([fileBytes], { type: "application/x-zip-compressed" }),
    fileName,
  );
  form.append("channel", "listed");
  const uploadResult = await requestRaw(
    fetchFn,
    `${base}/addons/upload/`,
    { method: "POST", headers: authHeaders(), body: form },
    "AMO upload",
  );
  if (
    !uploadResult.ok ||
    !isRecord(uploadResult.json) ||
    typeof uploadResult.json.uuid !== "string"
  ) {
    throw statusError("AMO upload", uploadResult);
  }
  const uploadUuid = uploadResult.json.uuid;
  log(`AMO: uploaded ${fileName}, upload id ${uploadUuid}; polling validation`);

  // 2. poll until the validator has processed the upload. processed+valid
  //    is the documented terminal success; processed+invalid is terminal
  //    failure with the validation blob worth reading.
  const uploadPayload = await pollOperation({
    label: `AMO upload ${uploadUuid}`,
    fetchStatus: async () => {
      const result = await requestRaw(
        fetchFn,
        `${base}/addons/upload/${encodeURIComponent(uploadUuid)}/`,
        { method: "GET", headers: authHeaders() },
        "AMO upload status",
      );
      if (!result.ok) throw statusError("AMO upload status", result);
      return isRecord(result.json) ? result.json : {};
    },
    isSucceeded: (payload) =>
      payload.processed === true && payload.valid === true,
    isFailed: (payload) =>
      payload.processed === true && payload.valid === false,
    describeFailure: (payload) =>
      `AMO validation failed for upload ${uploadUuid}: ${validationExcerpt(payload)}`,
    timeoutMs: pollTimeoutMs,
    initialIntervalMs: pollIntervalMs,
    maxIntervalMs: maxPollIntervalMs,
    sleep,
    now: nowMs,
    log,
  });
  const versionNumber =
    typeof uploadPayload.version === "string" ? uploadPayload.version : null;
  log(
    `AMO: upload ${uploadUuid} valid${versionNumber ? ` (version ${versionNumber})` : ""}; creating version`,
  );

  // 3. create the version from the validated upload. In v5 this both
  //    attaches and submits for review; there is no extra submit call.
  //    A rerun for a version AMO already has lands here as HTTP 409.
  const addonPath = encodeURIComponent(addonId);
  const createResult = await requestRaw(
    fetchFn,
    `${base}/addons/addon/${addonPath}/versions/`,
    {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ upload: uploadUuid }),
    },
    "AMO version create",
  );
  if (createResult.ok) {
    const created = isRecord(createResult.json) ? createResult.json : {};
    const fileStatus =
      (isRecord(created.file) && typeof created.file.status === "string"
        ? created.file.status
        : null) ??
      (typeof created.status === "string" ? created.status : "unreviewed");
    const createdVersion =
      typeof created.version === "string" ? created.version : versionNumber;
    log(
      `AMO: version ${createdVersion ?? "?"} created, status ${fileStatus} (submitted for review)`,
    );
    return { uploadUuid, version: createdVersion, status: fileStatus };
  }
  if (
    createResult.status === 409 ||
    /already exists/i.test(createResult.text)
  ) {
    throw new PublishError(
      `AMO: version ${versionNumber ?? "(from manifest)"} already exists for ${addonId} (HTTP ${createResult.status}): ${excerpt(createResult.text)} - rerunning a tag whose version is already on AMO fails on purpose; bump the version instead`,
    );
  }
  if (createResult.status !== 404) {
    throw statusError("AMO version create", createResult);
  }

  // 4. first submission ever: the add-on record does not exist yet, so the
  //    versions endpoint 404s. PUT create-or-edit on the guid attaches the
  //    same upload (guid must match the manifest gecko id, which it does).
  log(
    `AMO: no add-on record for ${addonId} yet; creating it from the validated upload`,
  );
  const putResult = await requestRaw(
    fetchFn,
    `${base}/addons/addon/${addonPath}/`,
    {
      method: "PUT",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        version: { upload: uploadUuid, channel: "listed" },
      }),
    },
    "AMO add-on create",
  );
  if (!putResult.ok) {
    throw new PublishError(
      `AMO add-on create failed (HTTP ${putResult.status}): ${excerpt(putResult.text)} - if this is the first submission, create the listing once in the AMO Developer Hub, then rerun`,
    );
  }
  const putPayload = isRecord(putResult.json) ? putResult.json : {};
  const putVersion = isRecord(putPayload.version) ? putPayload.version : {};
  const putVersionNumber =
    typeof putVersion.version === "string" ? putVersion.version : versionNumber;
  log(
    `AMO: add-on created with version ${putVersionNumber ?? "?"} from upload ${uploadUuid}`,
  );
  return { uploadUuid, version: putVersionNumber, status: "unreviewed" };
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
  const version = typeof pkg.version === "string" ? pkg.version : "";
  if (!version) throw new PublishError("package.json needs a version");
  const fileName = `faceit-sidebar-rail-${version}-firefox.zip`;
  const fileBytes = await readFile(resolve(root, "release", fileName)).catch(
    () => {
      throw new PublishError(
        `missing ${fileName} in release/; run npm run package:firefox first`,
      );
    },
  );
  await publishFirefox({ env: process.env, fileBytes, fileName });
}

if (invokedDirectly(import.meta.url)) {
  await main();
}
