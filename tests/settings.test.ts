// Chrome storage is mocked in this test file only; there are no production mocks.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SETTINGS,
  HIDE_DELAY_RANGE,
  OPEN_DELAY_RANGE,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  coerceSettings,
  getSettings,
  migrateSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("coerceSettings", () => {
  it("returns defaults for missing, malformed, or untrusted values", () => {
    expect(coerceSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings([])).toEqual(DEFAULT_SETTINGS);
    expect(coerceSettings("nope")).toEqual(DEFAULT_SETTINGS);

    expect(
      coerceSettings({
        enabled: "yes",
        hint: 1,
        hideDelay: "not a number",
        railWidth: 320,
        extra: "drop me",
      }),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values, clamps hideDelay, and drops railWidth", () => {
    expect(
      coerceSettings({ enabled: false, hint: false, hideDelay: 500 }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 500,
    });

    expect(coerceSettings({ hideDelay: -50 }).hideDelay).toBe(
      HIDE_DELAY_RANGE.min,
    );
    expect(coerceSettings({ hideDelay: 5000 }).hideDelay).toBe(
      HIDE_DELAY_RANGE.max,
    );
    expect(coerceSettings({ hideDelay: 500.6 }).hideDelay).toBe(501);
    expect(coerceSettings({ hideDelay: Number.NaN }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );

    const result = coerceSettings({ railWidth: 300, hint: true });
    expect(Object.keys(result)).not.toContain("railWidth");
    expect(JSON.stringify(result)).not.toContain("railWidth");
  });

  it("never throws on hostile numeric values", () => {
    const invalidValues = [
      Symbol("bad"),
      1n,
      {},
      [],
      "",
      "   ",
      null,
      true,
      "500px",
    ];
    for (const hideDelay of invalidValues) {
      expect(() => coerceSettings({ hideDelay })).not.toThrow();
      expect(coerceSettings({ hideDelay }).hideDelay).toBe(
        DEFAULT_SETTINGS.hideDelay,
      );
    }
  });

  it("accepts numeric strings and always stamps the current schema version", () => {
    expect(coerceSettings({ hideDelay: "500" }).hideDelay).toBe(500);
    expect(coerceSettings({ version: 999 }).version).toBe(SETTINGS_VERSION);
  });
});

describe("migrateSettings", () => {
  it("migrates legacy and missing-version payloads through coercion", () => {
    expect(
      migrateSettings({
        version: 0,
        enabled: false,
        hideDelay: 1000,
        railWidth: 320,
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hideDelay: 1000,
    });
    expect(
      migrateSettings({ enabled: false, hint: false, hideDelay: 300 }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 300,
    });
    expect(migrateSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings("legacy garbage")).toEqual(DEFAULT_SETTINGS);
  });

  it("passes current payloads through with validation", () => {
    const current: Settings = {
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 750,
    };
    expect(migrateSettings(current)).toEqual(current);
    expect(migrateSettings({ ...current, hideDelay: 99999 }).hideDelay).toBe(
      HIDE_DELAY_RANGE.max,
    );
  });

  it("leaves room for ordered migration steps without changing the public entry point", () => {
    // The first schema has no older in-repo release; future versions append `migrations`.
    expect(
      migrateSettings({ version: SETTINGS_VERSION + 100, hint: false }).version,
    ).toBe(SETTINGS_VERSION);
    expect(
      migrateSettings({ version: SETTINGS_VERSION + 100, hint: false }).hint,
    ).toBe(false);
  });
});

describe("sidebar side (schema v2)", () => {
  it("stamps version 3 (v2 + openDelay) and defaults side to left", () => {
    expect(SETTINGS_VERSION).toBe(3);
    expect(DEFAULT_SETTINGS.side).toBe("left");
    expect(coerceSettings(undefined).side).toBe("left");
    expect(coerceSettings({}).side).toBe("left");
  });

  it("keeps a valid right side and rejects junk sides back to left", () => {
    expect(coerceSettings({ side: "right" }).side).toBe("right");
    expect(coerceSettings({ side: "left" }).side).toBe("left");
    for (const side of ["up", "", "LEFT", 1, true, null, {}, []]) {
      expect(coerceSettings({ side }).side).toBe("left");
    }
    expect(() => coerceSettings({ side: Symbol("x") })).not.toThrow();
    expect(coerceSettings({ side: Symbol("x") }).side).toBe("left");
  });

  it("migrates a v1 payload losslessly to side:left at the current version", () => {
    expect(
      migrateSettings({ version: 1, enabled: false, hint: false, hideDelay: 100 }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 100,
    });
    // a stray side field in a v1 payload is junk from that schema, not a choice
    expect(migrateSettings({ version: 1, side: "right" }).side).toBe("left");
    expect(migrateSettings({ enabled: true }).side).toBe("left");
  });

  it("preserves side:right on a current payload", () => {
    const current: Settings = { ...DEFAULT_SETTINGS, side: "right" };
    expect(migrateSettings(current)).toEqual(current);
    expect(migrateSettings({ ...current, side: "sideways" }).side).toBe("left");
  });

  it("persists side through updateSettings round trips", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const updated = await updateSettings({ side: "right" });
    expect(updated.side).toBe("right");
    expect(mock.read(SETTINGS_KEY)).toEqual(updated);
    expect(await getSettings()).toEqual(updated);
  });
});

describe("openDelay (schema v3)", () => {
  it("stamps version 3 and defaults openDelay to 0 (instant open)", () => {
    expect(SETTINGS_VERSION).toBe(3);
    expect(OPEN_DELAY_RANGE).toEqual({ min: 0, max: 1000 });
    expect(DEFAULT_SETTINGS.openDelay).toBe(0);
    expect(coerceSettings(undefined).openDelay).toBe(0);
    expect(coerceSettings({}).openDelay).toBe(0);
    expect(Object.keys(coerceSettings({}))).toContain("openDelay");
  });

  it("keeps valid values and clamps into 0..1000", () => {
    expect(coerceSettings({ openDelay: 300 }).openDelay).toBe(300);
    expect(coerceSettings({ openDelay: 0 }).openDelay).toBe(0);
    expect(coerceSettings({ openDelay: 1000 }).openDelay).toBe(1000);
    expect(coerceSettings({ openDelay: -50 }).openDelay).toBe(
      OPEN_DELAY_RANGE.min,
    );
    expect(coerceSettings({ openDelay: 1001 }).openDelay).toBe(
      OPEN_DELAY_RANGE.max,
    );
    expect(coerceSettings({ openDelay: 5000 }).openDelay).toBe(
      OPEN_DELAY_RANGE.max,
    );
    expect(coerceSettings({ openDelay: 300.6 }).openDelay).toBe(301);
  });

  it("falls back to 0 for junk without throwing (string/null/object/array/bool)", () => {
    for (const openDelay of [
      "soon",
      "300px",
      "",
      "   ",
      null,
      undefined,
      {},
      [],
      true,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(() => coerceSettings({ openDelay })).not.toThrow();
      expect(coerceSettings({ openDelay }).openDelay).toBe(
        DEFAULT_SETTINGS.openDelay,
      );
    }
    expect(() => coerceSettings({ openDelay: Symbol("x") })).not.toThrow();
    expect(coerceSettings({ openDelay: Symbol("x") }).openDelay).toBe(0);
    expect(coerceSettings({ openDelay: 1n }).openDelay).toBe(0);
  });

  it("migrates v1 and v2 payloads to openDelay 0, keeping other fields", () => {
    expect(
      migrateSettings({
        version: 1,
        enabled: false,
        hint: false,
        hideDelay: 100,
        side: "right",
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 100,
    });
    // v2 had no dwell - even a stray openDelay in a v2 payload is stamped 0
    expect(
      migrateSettings({
        version: 2,
        enabled: false,
        hideDelay: 100,
        side: "right",
        openDelay: 500,
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hideDelay: 100,
      side: "right",
      openDelay: 0,
    });
    expect(migrateSettings({ version: 2 }).openDelay).toBe(0);
    expect(migrateSettings({}).openDelay).toBe(0);
  });

  it("preserves a valid openDelay on a current v3 payload", () => {
    const current: Settings = { ...DEFAULT_SETTINGS, openDelay: 300 };
    expect(migrateSettings(current)).toEqual(current);
    expect(migrateSettings({ ...current, openDelay: 99999 }).openDelay).toBe(
      OPEN_DELAY_RANGE.max,
    );
  });

  it("persists openDelay through updateSettings round trips", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const updated = await updateSettings({ openDelay: 300 });
    expect(updated.openDelay).toBe(300);
    expect(mock.read(SETTINGS_KEY)).toEqual(updated);
    expect(await getSettings()).toEqual(updated);

    const clamped = await updateSettings({ openDelay: 5000 });
    expect(clamped.openDelay).toBe(OPEN_DELAY_RANGE.max);
  });
});

describe("chrome.storage.sync persistence", () => {
  it("writes, reads, and merges updates in a round trip", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    const updated = await updateSettings({
      enabled: false,
      hint: false,
      hideDelay: 450.4,
    });
    expect(updated).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 450,
    });
    expect(mock.read(SETTINGS_KEY)).toEqual(updated);
    expect(await getSettings()).toEqual(updated);

    const merged = await updateSettings({ hint: true });
    expect(merged).toEqual({ ...updated, hint: true });
    expect(merged.enabled).toBe(false);
    expect(merged.hideDelay).toBe(450);
  });

  it("recovers invalid stored payloads when reading", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: { version: 1, hideDelay: 99999, hint: "no" },
    });
    vi.stubGlobal("chrome", mock.chrome);

    expect(await getSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      hideDelay: HIDE_DELAY_RANGE.max,
    });
  });

  it("subscribes only to settings changes in sync storage and unsubscribes", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const seen: Settings[] = [];
    const unsubscribe = onSettingsChanged((settings) => seen.push(settings));
    expect(mock.listenerCount()).toBe(1);

    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, hint: false },
    });
    expect(seen.at(-1)).toEqual({ ...DEFAULT_SETTINGS, hint: false });

    unsubscribe();
    expect(mock.listenerCount()).toBe(0);
  });
});
