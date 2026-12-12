// Type surface for publish-util.mjs (the runtime stays plain .mjs).

export interface FetchResponseLike {
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export type FetchLike = (
  url: string,
  init?: FetchInitLike,
) => Promise<FetchResponseLike>;
export type SleepLike = (ms: number) => Promise<void>;
export type LogLike = (message: string) => void;

export class PublishError extends Error {}

export function assertTagMatchesVersion(tag: string, version: string): void;
export function requireEnv(
  env: Record<string, string | undefined>,
  names: string[],
): Record<string, string>;
export function intEnv(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number;
export function excerpt(text: string, maxLength?: number): string;
export function operationIdFromLocation(
  location: string | null | undefined,
): string;
export function defaultSleep(ms: number): Promise<void>;
export function isRecord(value: unknown): value is Record<string, unknown>;
export function invokedDirectly(metaUrl: string): boolean;

export interface PollOptions<T> {
  label: string;
  fetchStatus: () => Promise<T>;
  isSucceeded: (status: T) => boolean;
  isFailed: (status: T) => boolean;
  describeFailure: (status: T) => string;
  timeoutMs: number;
  initialIntervalMs: number;
  maxIntervalMs: number;
  sleep?: SleepLike;
  now?: () => number;
  log?: LogLike;
}

export function pollOperation<T>(options: PollOptions<T>): Promise<T>;

export interface RawResult {
  status: number;
  ok: boolean;
  json: unknown;
  text: string;
  headers: { get(name: string): string | null };
}

export function requestRaw(
  fetchFn: FetchLike,
  url: string,
  init: FetchInitLike,
  label: string,
): Promise<RawResult>;
export function statusError(label: string, result: RawResult): PublishError;
