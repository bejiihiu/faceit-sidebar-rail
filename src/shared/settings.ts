/**
 * Settings live in chrome.storage.sync and nowhere else: the popup writes them, the content script
 * reads them and subscribes to changes, so two tabs and the popup never drift apart.
 *
 * Everything that comes out of storage is untrusted - it may be written by another version of the
 * extension, edited by hand, or left over from a schema we no longer have. `coerceSettings` is the
 * single gate: it never throws and always returns a usable object.
 */

import { clampInt } from "./clamp";

export const SETTINGS_KEY = "settings";

/** Bump this and register a step in `migrations` whenever a stored field changes meaning. */
export const SETTINGS_VERSION = 3;

/** Which screen edge the rail slides from. */
export type SidebarSide = "left" | "right";

export type Settings = {
  /** Schema version of the stored payload. Stamped on every write, never edited by the UI. */
  version: number;
  /** Master switch. Off means the extension leaves the page exactly as FACEIT shipped it. */
  enabled: boolean;
  /** Show a thin grab-handle hint at the configured edge. */
  hint: boolean;
  /** How long the pointer has to be away before the rail closes, in milliseconds. */
  hideDelay: number;
  /** How long the pointer has to stay at the edge before the rail opens, in milliseconds. */
  openDelay: number;
  /** Screen edge the rail is anchored to. */
  side: SidebarSide;
};

export const HIDE_DELAY_RANGE = { min: 0, max: 2000 } as const;

export const OPEN_DELAY_RANGE = { min: 0, max: 1000 } as const;

export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  enabled: true,
  hint: true,
  hideDelay: 250,
  openDelay: 0,
  side: "left",
};

type RawSettings = Record<string, unknown>;

/** A migration takes one older payload and returns the shape the next version expects. */
type Migration = {
  /** Version this step produces. */
  to: number;
  run: (raw: RawSettings) => RawSettings;
};

const migrations: readonly Migration[] = [
  {
    // v1 payloads predate the side choice; left is what v1 always did, and
    // any stray side field in a v1 payload is junk from a schema without it
    to: 2,
    run: (raw) => ({ ...raw, side: "left" }),
  },
  {
    // v2 opened instantly on edge hover, so v3 stamps 0 and keeps instant
    // opening until the user opts into a dwell - behaviour does not change
    // under existing users just because the schema moved
    to: 3,
    run: (raw) => ({ ...raw, openDelay: 0 }),
  },
];

function isRecord(value: unknown): value is RawSettings {
  try {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false; // revoked proxies throw on Array.isArray - treat as junk
  }
}

// hostile inputs can throw from property traps; every read at the trust
// boundary goes through here so coerce/migrate really never throw
function safeGet(source: RawSettings, key: string): unknown {
  try {
    return source[key];
  } catch {
    return undefined;
  }
}

function safeCopy(raw: RawSettings): RawSettings {
  try {
    return { ...raw };
  } catch {
    return {};
  }
}

export function coerceSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {};
  const enabled = safeGet(source, "enabled");
  const hint = safeGet(source, "hint");
  const side = safeGet(source, "side");
  return {
    version: SETTINGS_VERSION,
    enabled:
      typeof enabled === "boolean" ? enabled : DEFAULT_SETTINGS.enabled,
    hint: typeof hint === "boolean" ? hint : DEFAULT_SETTINGS.hint,
    hideDelay: clampInt(
      safeGet(source, "hideDelay"),
      HIDE_DELAY_RANGE,
      DEFAULT_SETTINGS.hideDelay,
    ),
    openDelay: clampInt(
      safeGet(source, "openDelay"),
      OPEN_DELAY_RANGE,
      DEFAULT_SETTINGS.openDelay,
    ),
    side: side === "right" || side === "left" ? side : DEFAULT_SETTINGS.side,
  };
}

/**
 * Runs the stored payload up to the current schema, then coerces it. A payload without a version
 * is treated as legacy (version 0) and simply coerced, which is what a first-run install sees.
 */
export function migrateSettings(raw: unknown): Settings {
  let data: RawSettings = isRecord(raw) ? safeCopy(raw) : {};
  const rawVersion = safeGet(data, "version");
  let version = typeof rawVersion === "number" ? rawVersion : 0;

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
  return safeGet(stored, SETTINGS_KEY);
}

export async function getSettings(): Promise<Settings> {
  return migrateSettings(await readStorage());
}

async function applySettingsPatch(
  patch: Partial<Omit<Settings, "version">>,
): Promise<Settings> {
  // a hostile patch object can throw on spread just like stored junk can
  let patchCopy: RawSettings = {};
  try {
    patchCopy = { ...patch };
  } catch {
    patchCopy = {};
  }
  const next = coerceSettings({ ...(await getSettings()), ...patchCopy });
  await chrome.storage.sync.set({ [SETTINGS_KEY]: next });
  return next;
}

// In-process promise chain serializes read-modify-write cycles, so two
// patches fired in the same tick merge instead of clobbering each other.
// ponytail: per-context lock only - two different extension contexts (popup
// vs another popup) can still race; chrome.storage has no transaction API,
// upgrade path would be a background-owned write queue if that ever matters.
let updateChain: Promise<void> = Promise.resolve();

/**
 * Merges a partial change into what is stored now. Concurrent calls from this
 * context are serialized, so disjoint patches merge; same-field patches are
 * last-writer-wins in call order.
 */
export function updateSettings(
  patch: Partial<Omit<Settings, "version">>,
): Promise<Settings> {
  const run = updateChain.then(() => applySettingsPatch(patch));
  // keep the chain alive after a rejection so one failed write doesn't jam
  // every later update; the caller still sees its own rejection via `run`
  updateChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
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
