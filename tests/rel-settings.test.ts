// Area A: hostile-input safety + prototype-pollution checks for shared settings.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SETTINGS,
  HIDE_DELAY_RANGE,
  OPEN_DELAY_RANGE,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  coerceSettings,
  migrateSettings,
  updateSettings,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

afterEach(() => {
  vi.unstubAllGlobals();
});

// v2 added side, v3 added openDelay; the key list grows with the schema on purpose
const RESULT_KEYS = [
  "version",
  "enabled",
  "hint",
  "hideDelay",
  "openDelay",
  "side",
].sort();

function expectSafeSettings(value: unknown): Settings {
  const result = coerceSettings(value);
  expect(Object.keys(result).sort()).toEqual(RESULT_KEYS);
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  expect(result.version).toBe(SETTINGS_VERSION);
  expect(typeof result.enabled).toBe("boolean");
  expect(typeof result.hint).toBe("boolean");
  expect(["left", "right"]).toContain(result.side);
  expect(Number.isInteger(result.hideDelay)).toBe(true);
  expect(result.hideDelay).toBeGreaterThanOrEqual(HIDE_DELAY_RANGE.min);
  expect(result.hideDelay).toBeLessThanOrEqual(HIDE_DELAY_RANGE.max);
  expect(Number.isInteger(result.openDelay)).toBe(true);
  expect(result.openDelay).toBeGreaterThanOrEqual(OPEN_DELAY_RANGE.min);
  expect(result.openDelay).toBeLessThanOrEqual(OPEN_DELAY_RANGE.max);
  return result;
}

describe("coerceSettings exhaustive hostile-input fuzz", () => {
  const hostileValues: unknown[] = [
    undefined,
    null,
    true,
    false,
    0,
    1,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -0,
    Number.MAX_SAFE_INTEGER,
    1e21,
    "",
    "   ",
    " ",
    "\n\t",
    "500px",
    "500",
    "500.6",
    "true",
    "500",
    Symbol("hostile"),
    Symbol.for("settings"),
    1n,
    BigInt("500"),
    [],
    [500],
    [[]],
    {},
    { hideDelay: 500 },
    { enabled: false, hint: false, hideDelay: 500, extra: "drop" },
    { enabled: false, hint: false, hideDelay: 500, extra: "drop" },
    Object.freeze({ enabled: false, hint: false, hideDelay: 500 }),
    Object.freeze({ hideDelay: 500 }),
    Object.create(null),
    Object.create(null),
    new Date(),
    /regex/,
    () => undefined,
    { __proto__: { enabled: false, hint: false, hideDelay: 9999 } },
    JSON.parse(
      '{"__proto__":{"enabled":false,"hint":false,"hideDelay":9999,"polluted":"yes"}}',
    ),
    JSON.parse(
      '{"constructor":{"prototype":{"polluted":"yes"}},"enabled":false}',
    ),
  ];

  it("never throws and always returns a usable, clean object for non-throwing hostile inputs", () => {
    for (const value of hostileValues) {
      expect(() => coerceSettings(value)).not.toThrow();
      expectSafeSettings(value);
    }
  });

  it("handles a Proxy that does not throw but returns hostile values", () => {
    const proxy = new Proxy(
      {},
      {
        get() {
          return Symbol("hostile");
        },
      },
    );
    expectSafeSettings(proxy);

    const proxyReturnsHostileStrings = new Proxy(
      {},
      {
        get() {
          return "500px";
        },
      },
    );
    expect(coerceSettings(proxyReturnsHostileStrings)).toEqual(DEFAULT_SETTINGS);
  });

  it("never throws on throwing Proxy traps (get / ownKeys / revoked)", () => {
    // every trap throws -> all fields fall back, migrate copy fails safe
    const throwing = new Proxy(
      {},
      {
        get(): never {
          throw new Error("trap boom");
        },
        ownKeys(): never {
          throw new Error("trap boom");
        },
      },
    );
    expect(() => coerceSettings(throwing)).not.toThrow();
    expect(coerceSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(() => migrateSettings(throwing)).not.toThrow();
    expect(migrateSettings(throwing)).toEqual(DEFAULT_SETTINGS);

    // only hideDelay throws -> valid sibling fields survive
    const partialThrow = new Proxy(
      { enabled: false, hint: false, hideDelay: 500 },
      {
        get(target, prop) {
          if (prop === "hideDelay") throw new Error("hideDelay boom");
          const value: unknown = Reflect.get(target, prop);
          return value;
        },
      },
    );
    expect(coerceSettings(partialThrow)).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
    });

    // revoked proxy throws on Array.isArray / property access
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    expect(() => coerceSettings(revocable.proxy)).not.toThrow();
    expect(coerceSettings(revocable.proxy)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(revocable.proxy)).toEqual(DEFAULT_SETTINGS);
  });

  it("handles frozen source objects without mutating them", () => {
    const source = Object.freeze({
      enabled: false,
      hint: false,
      hideDelay: 500,
      extra: "x",
    });
    const snapshot = JSON.stringify(source);
    expect(coerceSettings(source)).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 500,
    });
    expect(JSON.stringify(source)).toBe(snapshot);
  });

  it("applies defaults for malformed fields while keeping valid known fields", () => {
    expect(
      coerceSettings({
        version: "future",
        enabled: "false",
        hint: 1,
        hideDelay: "500px",
        railWidth: 300,
        __proto__: { polluted: true },
        constructor: { prototype: { polluted: true } },
      }),
    ).toEqual(DEFAULT_SETTINGS);

    expect(
      coerceSettings({
        version: 999,
        enabled: false,
        hint: false,
        hideDelay: 500,
        railWidth: 300,
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 500,
    });
  });

  it("clamps hideDelay: min/max/rounding/half/-0/NaN/±Infinity/-1/huge/MAX_SAFE_INTEGER/1e21", () => {
    const cases: Array<[unknown, number]> = [
      [HIDE_DELAY_RANGE.min, 0],
      [HIDE_DELAY_RANGE.max, 2000],
      [-50, 0],
      [-1, 0],
      [-0, 0],
      [0, 0],
      [0.4, 0],
      [0.5, 1],
      [0.6, 1],
      [500.4, 500],
      [500.5, 501],
      [500.6, 501],
      [1999.5, 2000],
      [2001, 2000],
      [Number.MAX_SAFE_INTEGER, 2000],
      [1e21, 2000],
      [Number.NaN, DEFAULT_SETTINGS.hideDelay],
      [Number.POSITIVE_INFINITY, DEFAULT_SETTINGS.hideDelay],
      [Number.NEGATIVE_INFINITY, DEFAULT_SETTINGS.hideDelay],
      [Number.MAX_SAFE_INTEGER.toString(), 2000],
    ];

    for (const [input, expected] of cases) {
      expect(coerceSettings({ hideDelay: input }).hideDelay, String(input)).toBe(
        expected,
      );
    }

    expect(Object.is(coerceSettings({ hideDelay: -0 }).hideDelay, -0)).toBe(
      false,
    );
  });

  it("accepts trimmed numeric strings; rejects empty/whitespace, px, and locale digits", () => {
    expect(coerceSettings({ hideDelay: "500" }).hideDelay).toBe(500);
    expect(coerceSettings({ hideDelay: "500.6" }).hideDelay).toBe(501);
    expect(coerceSettings({ hideDelay: " 500.6 " }).hideDelay).toBe(501);
    expect(coerceSettings({ hideDelay: "500px" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    expect(coerceSettings({ hideDelay: "" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    expect(coerceSettings({ hideDelay: "   " }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    // locale digits (Arabic-Indic, Devanagari, fullwidth) are not numeric strings for JS Number()
    expect(coerceSettings({ hideDelay: "٥٠٠" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    expect(coerceSettings({ hideDelay: "५००" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    expect(coerceSettings({ hideDelay: "５００" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
    expect(coerceSettings({ hideDelay: "500，6" }).hideDelay).toBe(
      DEFAULT_SETTINGS.hideDelay,
    );
  });

  it("only accepts real booleans for enabled/hint; drops extra keys incl railWidth + pollution keys", () => {
    for (const bad of ["true", "false", 1, 0, null, {}, [], "yes"]) {
      expect(coerceSettings({ enabled: bad }).enabled).toBe(
        DEFAULT_SETTINGS.enabled,
      );
      expect(coerceSettings({ hint: bad }).hint).toBe(DEFAULT_SETTINGS.hint);
    }

    const result = expectSafeSettings({
      enabled: false,
      hint: false,
      hideDelay: 500,
      railWidth: 300,
      __proto__: { polluted: true },
      constructor: { prototype: { polluted: true } },
      prototype: { polluted: true },
      version: 999,
    });
    expect(JSON.stringify(result)).not.toContain("railWidth");
    expect(JSON.stringify(result)).not.toContain("polluted");
  });
});

describe("prototype pollution resistance", () => {
  function expectNoPollution(): void {
    const probe = {} as Record<string, unknown>;
    expect(probe.polluted).toBeUndefined();
    expect(probe.enabled).toBeUndefined();
    expect(probe.hint).toBeUndefined();
    expect(probe.hideDelay).toBeUndefined();
    expect(probe.version).toBeUndefined();
    expect(probe.enabledPolluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).enabled).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).hideDelay).toBeUndefined();
  }

  it("coerceSettings + migrateSettings do not pollute Object.prototype from JSON.parse payloads", () => {
    const payloads = [
      '{"__proto__":{"enabled":false,"hint":false,"hideDelay":9999,"polluted":"yes"}}',
      '{"constructor":{"prototype":{"polluted":"yes"}}}',
      '{"prototype":{"polluted":"yes"}}',
      '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"hideDelay":500}',
    ];

    for (const payload of payloads) {
      const raw = JSON.parse(payload) as unknown;
      expect(() => coerceSettings(raw)).not.toThrow();
      expect(() => migrateSettings(raw)).not.toThrow();

      const coerced = coerceSettings(raw);
      const migrated = migrateSettings(raw);
      expect(Object.getPrototypeOf(coerced)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(migrated)).toBe(Object.prototype);
      expect(Object.keys(coerced).sort()).toEqual(RESULT_KEYS);
      expect(Object.keys(migrated).sort()).toEqual(RESULT_KEYS);
      expectNoPollution();
    }
  });

  it("migrateSettings keeps own __proto__ keys inert instead of copying prototype", () => {
    const raw = JSON.parse(
      '{"__proto__":{"enabled":false},"version":1,"enabled":true}',
    ) as Record<string, unknown>; // keep an own __proto__ key, not prototype assignment
    expect(Object.prototype.hasOwnProperty.call(raw, "__proto__")).toBe(true);

    const migrated = migrateSettings(raw);
    expect(migrated.enabled).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(migrated, "__proto__")).toBe(
      false,
    );
    expectNoPollution();
  });

  it("updateSettings patch with __proto__ / constructor.prototype keys cannot pollute or smuggle fields", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const patch: unknown = JSON.parse(
      '{"__proto__":{"enabled":false,"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"prototype":{"polluted":"yes"}}',
    );
    // hostile caller; type contract only allows known keys
    await updateSettings(patch as Partial<Omit<Settings, "version">>);

    const stored = mock.read(SETTINGS_KEY);
    expect(stored).toEqual(DEFAULT_SETTINGS);
    expectNoPollution();
  });

  it("updateSettings cannot write version or unknown keys, even when passed at runtime", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const patch = {
      enabled: false,
      version: 999,
      hideDelay: 500,
      railWidth: 300,
      extra: "drop",
    } as Partial<Omit<Settings, "version">> & Record<string, unknown>;

    const result = await updateSettings(patch);
    expect(result.version).toBe(SETTINGS_VERSION);
    expect(Object.keys(result).sort()).toEqual(RESULT_KEYS);
    expect(result.hideDelay).toBe(500);
    expect(result.enabled).toBe(false);
    expect(JSON.stringify(mock.read(SETTINGS_KEY))).not.toContain("railWidth");
    expect(JSON.stringify(mock.read(SETTINGS_KEY))).not.toContain("extra");
    expect(JSON.stringify(mock.read(SETTINGS_KEY))).not.toContain("999");
  });
});

describe("migrateSettings version handling", () => {
  it("treats missing / legacy / malformed versions safely and stamps current version", () => {
    const versionCases: unknown[] = [
      undefined,
      null,
      -1,
      -Infinity,
      -0,
      0,
      1,
      1.5,
      2,
      999,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER,
      "1",
      "1.5",
      "0",
      "",
      "future",
      true,
      false,
      Symbol("1"),
      1n,
      {},
      [],
    ];

    for (const version of versionCases) {
      const raw = { version, enabled: false, hint: false, hideDelay: 500 };
      let result: Settings | undefined;
      expect(() => { result = migrateSettings(raw); }).not.toThrow();
      expect(result).toEqual({
        ...DEFAULT_SETTINGS,
        enabled: false,
        hint: false,
        hideDelay: 500,
        version: SETTINGS_VERSION,
      });
    }
  });

  it("treats missing version as legacy 0; keeps valid fields; drops legacy railWidth", () => {
    expect(
      migrateSettings({
        enabled: false,
        hint: false,
        hideDelay: 300,
        railWidth: 320,
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 300,
    });

    expect(migrateSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings("legacy garbage")).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings([])).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(42)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(true)).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(Symbol("x"))).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(1n)).toEqual(DEFAULT_SETTINGS);
  });

  it("future version payloads are coerced, not crashed; version output is current", () => {
    const future = migrateSettings({
      version: SETTINGS_VERSION + 100,
      hint: false,
      hideDelay: 99999,
    });
    expect(future.version).toBe(SETTINGS_VERSION);
    expect(future.hint).toBe(false);
    expect(future.hideDelay).toBe(HIDE_DELAY_RANGE.max);
  });

  it("does not mutate the caller's object", () => {
    const raw = { version: 0, enabled: false, hideDelay: 500 };
    const snapshot = JSON.stringify(raw);
    migrateSettings(raw);
    expect(JSON.stringify(raw)).toBe(snapshot);

    const frozen = Object.freeze({ version: 0, enabled: false });
    expect(() => migrateSettings(frozen)).not.toThrow();
  });
});
