// Type surface for publish-edge.mjs (the runtime stays plain .mjs).
import type { FetchLike, LogLike, SleepLike } from "./publish-util.d.mts";

export const EDGE_API_BASE: string;
export const EDGE_TOKEN_SCOPE: string;

export function getEdgeAccessToken(args: {
  fetchFn?: FetchLike;
  tenantId: string;
  clientId: string;
  clientSecret: string;
}): Promise<string>;

export interface EdgePublishDeps {
  env: Record<string, string | undefined>;
  fetchFn?: FetchLike;
  zipBytes: Buffer | Uint8Array;
  extensionId?: string;
  apiBase?: string;
  notes?: string;
  sleep?: SleepLike;
  nowMs?: () => number;
  log?: LogLike;
  pollTimeoutMs?: number;
  pollIntervalMs?: number;
  maxPollIntervalMs?: number;
}

export interface EdgePublishResult {
  uploadOperationId: string;
  publishOperationId: string;
  publishMessage: string | null;
}

export function publishEdge(deps: EdgePublishDeps): Promise<EdgePublishResult>;
