/**
 * Settings live in chrome.storage.sync and nowhere else: the popup writes them, the content script
 * reads them and subscribes to changes, so two tabs and the popup never drift apart.
 *
 * Everything that comes out of storage is untrusted - it may be written by another version of the
 * extension, edited by hand, or left over from a schema we no longer have. `coerceSettings` is the
 * single gate: it never throws and always returns a usable object.
 */

export const SETTINGS_KEY = "settings";

/** Bump this and register a step in `migrations` whenever a stored field changes meaning. */
export const SETTINGS_VERSION = 1;

export type Settings = {
  /** Schema version of the stored payload. Stamped on every write, never edited by the UI. */
  version: number;
  /** Master switch. Off means the extension leaves the page exactly as FACEIT shipped it. */
  enabled: boolean;
  /** Show a thin grab-handle hint at the left edge. */
  hint: boolean;
  /** How long the pointer has to be away before the rail closes, in milliseconds. */
  hideDelay: number;
};

export const HIDE_DELAY_RANGE = { min: 0, max: 2000 } as const;

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  enabled: true,
  hint: true,
  hideDelay: 250,
};

type RawSettings = Record<string, unknown>;

/** A migration takes one older payload and returns the shape the next version expects. */
type Migration = {
  /** Version this step produces. */
  to: number;
  run: (raw: RawSettings) => RawSettings;
};

/**
 * Empty on the first release. Add a step here and bump SETTINGS_VERSION when 1.0 changes a field,
 * e.g. `{ to: 2, run: (raw) => ({ ...raw, hideDelay: 300 }) }`.
 */
const migrations: readonly Migration[] = [];

function isRecord(value: unknown): value is RawSettings {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampInt(
  value: unknown,
  range: { min: number; max: number },
  fallback: number,
): number {
  let parsed: number;
  if (typeof value === "number") parsed = value;
  else if (typeof value === "string" && value.trim() !== "")
    parsed = Number(value);
  else return fallback;

  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(parsed)));
}

export function coerceSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {};
  return {
    version: SETTINGS_VERSION,
    enabled:
      typeof source.enabled === "boolean"
        ? source.enabled
        : DEFAULT_SETTINGS.enabled,
    hint:
      typeof source.hint === "boolean" ? source.hint : DEFAULT_SETTINGS.hint,
    hideDelay: clampInt(
      source.hideDelay,
      HIDE_DELAY_RANGE,
      DEFAULT_SETTINGS.hideDelay,
    ),
  };
}

/**
 * Runs the stored payload up to the current schema, then coerces it. A payload without a version
 * is treated as legacy (version 0) and simply coerced, which is what a first-run install sees.
 */
export function migrateSettings(raw: unknown): Settings {
  let data: RawSettings = isRecord(raw) ? { ...raw } : {};
  let version = typeof data.version === "number" ? data.version : 0;

  for (const step of migrations) {
    if (version >= step.to) continue;
    data = step.run(data);
    version = step.to;
  }

  return coerceSettings(data);
}

async function readStorage(): Promise<unknown> {
  const stored: unknown = await chrome.storage.sync.get(SETTINGS_KEY);
  if (!isRecord(stored)) return undefined;
  return stored[SETTINGS_KEY];
}

export async function getSettings(): Promise<Settings> {
  return migrateSettings(await readStorage());
}

/** Merges a partial change into what is stored now, so two controls never clobber each other. */
export async function updateSettings(
  patch: Partial<Omit<Settings, "version">>,
): Promise<Settings> {
  const next = coerceSettings({ ...(await getSettings()), ...patch });
  await chrome.storage.sync.set({ [SETTINGS_KEY]: next });
  return next;
}

/**
 * Fires on every settings change from any context. Returns an unsubscribe function; call it when
 * the caller goes away instead of leaking a listener for the lifetime of the page.
 */
export function onSettingsChanged(
  listener: (settings: Settings) => void,
): () => void {
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== "sync") return;
    const change = changes[SETTINGS_KEY];
    if (!change) return;
    const newValue: unknown = change.newValue;
    listener(migrateSettings(newValue));
  };

  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
