// Shared helpers for the CI publish scripts (scripts/publish/).
// Pure Node (node: imports only), duck-typed fetch/exec/sleep so tests run
// offline. Nothing here prints credential values: errors carry status codes
// and excerpts of *response* bodies only, never request headers or bodies.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export class PublishError extends Error {}

export function assertTagMatchesVersion(tag, version) {
  if (!tag || typeof tag !== "string") {
    throw new PublishError(`missing release tag (expected v${version})`);
  }
  if (!version || typeof version !== "string") {
    throw new PublishError("package.json needs a version string");
  }
  if (tag !== `v${version}`) {
    throw new PublishError(
      `tag "${tag}" does not match package.json version "${version}" (expected v${version}); bump the version, commit, then tag`,
    );
  }
}

// names the *slots*, never values. Missing slots fail the job loudly so a
// store the owner expects published is never silently skipped.
export function requireEnv(env, names) {
  const values = {};
  const missing = [];
  for (const name of names) {
    const raw = env?.[name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (value) values[name] = value;
    else missing.push(name);
  }
  if (missing.length > 0) {
    throw new PublishError(
      `missing required secret(s): ${missing.join(", ")} - set them in GitHub Secrets (see docs/automation.md)`,
    );
  }
  return values;
}

export function intEnv(env, name, fallback) {
  const raw = env?.[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new PublishError(
      `env ${name} must be a positive integer, got "${raw}"`,
    );
  }
  return parsed;
}

export function excerpt(text, maxLength = 1200) {
  const flat = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > maxLength ? `${flat.slice(0, maxLength)}...` : flat;
}

export function operationIdFromLocation(location) {
  if (!location || typeof location !== "string" || !location.trim()) {
    throw new PublishError(
      "response is missing the operation id (Location header)",
    );
  }
  const cleaned = location.trim().split(/[?#]/)[0];
  const segments = cleaned.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  if (!last)
    throw new PublishError(
      "response is missing the operation id (Location header)",
    );
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function defaultSleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

// Bounded polling with exponential backoff (interval * 1.5, capped).
// fetchStatus supplies the raw status payload; callers map its documented
// status field to succeeded/failed. Terminal failure text comes from the
// caller so store-specific error fields land in the log excerpt.
export async function pollOperation(options) {
  const {
    label,
    fetchStatus,
    isSucceeded,
    isFailed,
    describeFailure,
    timeoutMs,
    initialIntervalMs,
    maxIntervalMs,
    sleep = defaultSleep,
    now = () => Date.now(),
    log = () => {},
  } = options;
  const startedAt = now();
  let interval = initialIntervalMs;
  for (;;) {
    const status = await fetchStatus();
    if (isSucceeded(status)) return status;
    if (isFailed(status)) {
      throw new PublishError(describeFailure(status));
    }
    const elapsed = now() - startedAt;
    if (elapsed >= timeoutMs) {
      throw new PublishError(
        `${label} timed out after ${timeoutMs}ms (last status: ${excerpt(JSON.stringify(status))})`,
      );
    }
    log(`${label}: in progress, polling again in ${interval}ms`);
    const wait = Math.min(interval, Math.max(0, timeoutMs - elapsed));
    await sleep(wait);
    interval = Math.min(maxIntervalMs, Math.ceil(interval * 1.5));
  }
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// One store API call: reads the body once as text, best-effort JSON parses
// it, and hands back { status, json, text, headers } for the caller to map
// its documented codes. Never logs the request.
export async function requestRaw(fetchFn, url, init, label) {
  let response;
  try {
    response = await fetchFn(url, init);
  } catch (error) {
    throw new PublishError(
      `${label} request to ${url} failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const text = await response.text();
  const json = parseJson(text);
  return {
    status: response.status,
    ok: response.ok,
    json,
    text,
    headers: response.headers,
  };
}

export function statusError(label, result) {
  return new PublishError(
    `${label} failed (HTTP ${result.status}): ${excerpt(result.text)}`,
  );
}

export function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invokedDirectly(metaUrl) {
  return Boolean(
    process.argv[1] && metaUrl === pathToFileURL(resolve(process.argv[1])).href,
  );
}
