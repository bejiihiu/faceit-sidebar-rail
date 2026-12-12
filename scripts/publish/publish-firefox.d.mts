// Type surface for publish-firefox.mjs (the runtime stays plain .mjs).
import type { FetchLike, LogLike, SleepLike } from "./publish-util.d.mts";

export const AMO_API_BASE: string;
export const AMO_UPLOAD_FIELD: string;

export function createAmoJwt(args: {
  issuer: string;
  signingKey: string;
  nowSeconds?: number;
  jti?: string;
}): string;

export interface FirefoxPublishDeps {
  env: Record<string, string | undefined>;
  fetchFn?: FetchLike;
  fileBytes: Buffer | Uint8Array;
  fileName?: string;
  addonId?: string;
  apiBase?: string;
  sleep?: SleepLike;
  nowMs?: () => number;
  log?: LogLike;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
  maxPollIntervalMs?: number;
}

export interface FirefoxPublishResult {
  uploadUuid: string;
  version: string | null;
  status: string;
}

export function publishFirefox(
  deps: FirefoxPublishDeps,
): Promise<FirefoxPublishResult>;
