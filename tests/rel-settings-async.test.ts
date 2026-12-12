// Area A async: chrome.storage.sync wiring, events, concurrency, rejection propagation.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  coerceSettings,
  getSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock, type StorageChange } from "./chrome-storage-mock";

afterEach(() => {
  vi.unstubAllGlobals();
});

function valid(partial: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...partial, version: SETTINGS_VERSION };
}

describe("chrome.storage.sync key + read paths", () => {
  it("getSettings reads only the 'settings' key; missing/non-record/frozen/null storage recover", async () => {
    // missing key
    let mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    // explicitly stored null
    mock = createChromeStorageMock({ [SETTINGS_KEY]: null });
    vi.stubGlobal("chrome", mock.chrome);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    // chrome.storage.sync.get itself resolves null
    mock = createChromeStorageMock();
    mock.chrome.storage.sync.get = () => Promise.resolve(null as unknown as Record<string, unknown>);
    vi.stubGlobal("chrome", mock.chrome);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    // chrome.storage.sync.get resolves a non-record
    for (const value of [undefined, null, [], "nope", 42, true]) {
      mock = createChromeStorageMock();
      mock.chrome.storage.sync.get = () =>
        Promise.resolve(value as unknown as Record<string, unknown>);
      vi.stubGlobal("chrome", mock.chrome);
      expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    }

    // record without the settings key + record with unrelated key + frozen stored payload
    mock = createChromeStorageMock({ unrelated: { hint: false } });
    vi.stubGlobal("chrome", mock.chrome);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    mock = createChromeStorageMock({
      [SETTINGS_KEY]: Object.freeze(valid({ enabled: false, hint: false })),
    });
    vi.stubGlobal("chrome", mock.chrome);
    expect(await getSettings()).toEqual(valid({ enabled: false, hint: false }));
  });

  it("getSettings sanitizes malformed stored payloads; get called with SETTINGS_KEY only", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: {
        version: "nope",
        enabled: "no",
        hint: null,
        hideDelay: "99999",
        railWidth: 300,
        extra: true,
      },
      unrelated: { enabled: false },
    });
    vi.stubGlobal("chrome", mock.chrome);

    const getCalls: unknown[][] = [];
    const originalGet = mock.chrome.storage.sync.get.bind(mock.chrome.storage.sync);
    mock.chrome.storage.sync.get = (key: string) => {
      getCalls.push([key]);
      return originalGet(key);
    };

    expect(await getSettings()).toEqual({ ...DEFAULT_SETTINGS, hideDelay: 2000 });
    expect(getCalls).toEqual([[SETTINGS_KEY]]);
  });

  it("updateSettings writes only chrome.storage.sync key 'settings'; nothing else touched", async () => {
    const mock = createChromeStorageMock({ unrelated: "keep me" });
    vi.stubGlobal("chrome", mock.chrome);

    const getKeys: string[] = [];
    const setPayloads: Array<Record<string, unknown>> = [];
    const originalGet = mock.chrome.storage.sync.get.bind(mock.chrome.storage.sync);
    const originalSet = mock.chrome.storage.sync.set.bind(mock.chrome.storage.sync);

    mock.chrome.storage.sync.get = (key: string) => {
      getKeys.push(key);
      return originalGet(key);
    };
    mock.chrome.storage.sync.set = (items: Record<string, unknown>) => {
      setPayloads.push(items);
      return originalSet(items);
    };

    await updateSettings({ enabled: false, hideDelay: 450.4 });

    expect(getKeys).toEqual([SETTINGS_KEY]);
    expect(setPayloads).toHaveLength(1);
    expect(Object.keys(setPayloads[0] ?? {})).toEqual([SETTINGS_KEY]);
    expect(setPayloads[0]?.[SETTINGS_KEY]).toEqual(
      valid({ enabled: false, hideDelay: 450 }),
    );
    expect(mock.read("unrelated")).toBe("keep me");
    expect(Object.keys(setPayloads[0] ?? {}).sort()).not.toContain("unrelated");
  });
});

describe("updateSettings merge semantics", () => {
  it("merges a partial change into currently stored settings field-by-field; version forced", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: valid({ enabled: false, hint: false, hideDelay: 450 }),
    });
    vi.stubGlobal("chrome", mock.chrome);

    const result = await updateSettings({ hint: true });
    expect(result).toEqual(valid({ enabled: false, hint: true, hideDelay: 450 }));
    expect(mock.read(SETTINGS_KEY)).toEqual(result);
  });

  it("recovers invalid stored payloads on write; clamps incoming patch; keeps stored other fields", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: { enabled: false, hint: "no", hideDelay: 99999, extra: 1 },
    });
    vi.stubGlobal("chrome", mock.chrome);

    const result = await updateSettings({ hint: false });
    // hideDelay in storage was clamped to max on read; hint patch applies; enabled kept
    expect(result).toEqual(
      valid({ enabled: false, hint: false, hideDelay: 2000 }),
    );
  });

  it("serialized concurrent patches on different fields merge when earlier write has landed", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    await updateSettings({ enabled: false });
    await updateSettings({ hint: false });
    await updateSettings({ hideDelay: 500 });

    expect(await getSettings()).toEqual(
      valid({ enabled: false, hint: false, hideDelay: 500 }),
    );
  });

  it("CONCURRENT disjoint patches merge via serialized updates (flipped from wave-1 clobber pin)", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    // Deliberate flip: wave-1 pinned last-writer-wins clobbering loudly;
    // updateSettings now serializes read-modify-write in-process, so both
    // disjoint patches must survive.
    await Promise.all([
      updateSettings({ enabled: false }),
      updateSettings({ hint: false }),
    ]);

    const stored = await getSettings();
    expect(stored.enabled).toBe(false);
    expect(stored.hint).toBe(false);
    expect(mock.read(SETTINGS_KEY)).toEqual(stored);
  });

  it("updateSettings survives a throwing-Proxy patch (patch dropped, stored kept)", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const hostilePatch = new Proxy(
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
    const result = await updateSettings(hostilePatch);
    expect(result).toEqual(DEFAULT_SETTINGS);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("CONCURRENT same-field patches: last write wins (call order in this mock), not merged", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    await Promise.all([
      updateSettings({ enabled: false }),
      updateSettings({ enabled: true }),
    ]);
    // last write called wins in mock; documents last-writer-wins, not merged conflict resolution
    expect((await getSettings()).enabled).toBe(true);
  });
});

describe("onSettingsChanged", () => {
  it("fires for settings in sync area only; unrelated keys + other areas + non-settings ignored", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const seen: Settings[] = [];
    const unsubscribe = onSettingsChanged((settings) => seen.push(settings));
    expect(mock.listenerCount()).toBe(1);

    await mock.chrome.storage.sync.set({ unrelated: { enabled: false } });
    expect(seen).toHaveLength(0);
    unsubscribe();
  });

  it("other storage areas (local/managed/session) + unrelated keys + malformed + removing key + missing key handled", () => {
    const captureListeners: Array<(changes: Record<string, StorageChange>, areaName: string) => void> = [];
    vi.stubGlobal("chrome", {
      storage: {
        onChanged: {
          addListener(l: (changes: Record<string, StorageChange>, areaName: string) => void): void {
            captureListeners.push(l);
          },
          removeListener(): void { /* noop */ },
        },
      },
    });
    const seen: Settings[] = [];
    onSettingsChanged((settings) => seen.push(settings));
    const listener = captureListeners[0];
    if (!listener) throw new Error("listener not registered");

    // unrelated key
    listener({ other: { newValue: valid({ enabled: false }) } }, "sync");
    expect(seen).toHaveLength(0);

    // other areas
    for (const area of ["local", "managed", "session", "", "SYNC"]) {
      listener({ [SETTINGS_KEY]: { newValue: valid({ enabled: false }) } }, area);
    }
    expect(seen).toHaveLength(0);

    // malformed newValue payloads
    const malformed: unknown[] = [
      null,
      "nope",
      [],
      42,
      true,
      { hideDelay: "bad", enabled: "no", hint: null, version: "x" },
      { hideDelay: 99999 },
      { hideDelay: Number.NaN },
      { hideDelay: Number.POSITIVE_INFINITY },
      { __proto__: { enabled: false } },
    ];
    for (const newValue of malformed) {
      listener({ [SETTINGS_KEY]: { newValue } }, "sync");
    }
    expect(seen.length).toBe(malformed.length);
    for (const settings of seen) {
      expect(coerceSettings(settings)).toEqual(settings);
    }

    // removing a key: change record exists, newValue === undefined -> defaults
    const beforeRemove = seen.length;
    listener({ [SETTINGS_KEY]: { oldValue: valid({ enabled: false }) } }, "sync");
    expect(seen).toHaveLength(beforeRemove + 1);
    expect(seen.at(-1)).toEqual(DEFAULT_SETTINGS);
    // explicitly newValue: undefined
    listener({ [SETTINGS_KEY]: { newValue: undefined } }, "sync");
    expect(seen.at(-1)).toEqual(DEFAULT_SETTINGS);

  });

  it("applies valid partial/full/extra-key payloads through migration + clamping", () => {
    const captureListeners: Array<(changes: Record<string, StorageChange>, areaName: string) => void> = [];
    const chromeStub = {
      storage: {
        onChanged: {
          addListener(l: (changes: Record<string, StorageChange>, areaName: string) => void): void { captureListeners.push(l); },
          removeListener(): void { /* noop */ },
        },
      },
    };
    vi.stubGlobal("chrome", chromeStub);

    const seen: Settings[] = [];
    onSettingsChanged((settings) => seen.push(settings));
    const listener = captureListeners[0];
    if (!listener) throw new Error("listener not registered");

    listener(
      {
        [SETTINGS_KEY]: {
          newValue: { enabled: false, hideDelay: 500.6, hint: false, extra: 1, version: 999 },
        },
      },
      "sync",
    );
    expect(seen.at(-1)).toEqual(valid({ enabled: false, hint: false, hideDelay: 501 }));
  });

  it("removing key vs malformed key removal both yield defaults; unrelated removals ignored", () => {
    const captureListeners: Array<(changes: Record<string, StorageChange>, areaName: string) => void> = [];
    vi.stubGlobal("chrome", {
      storage: {
        onChanged: {
          addListener(l: (changes: Record<string, StorageChange>, areaName: string) => void): void { captureListeners.push(l); },
          removeListener(): void { /* noop */ },
        },
      },
    });
    const seen: Settings[] = [];
    onSettingsChanged((s) => seen.push(s));
    const listener = captureListeners[0];
    if (!listener) throw new Error("no listener");

    listener({ unrelated: { oldValue: 1 } }, "sync"); // unrelated key removed
    expect(seen).toHaveLength(0);

    listener({ [SETTINGS_KEY]: { oldValue: valid({ enabled: false }) } }, "sync"); // settings key removed
    expect(seen.at(-1)).toEqual(DEFAULT_SETTINGS);
  });

  it("returns unsubscribe that removes exactly this listener; other listeners untouched", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const seenA: Settings[] = [];
    const seenB: Settings[] = [];
    const unsubscribeA = onSettingsChanged((s) => seenA.push(s));
    const unsubscribeB = onSettingsChanged((s) => seenB.push(s));
    expect(mock.listenerCount()).toBe(2);

    unsubscribeA();
    expect(mock.listenerCount()).toBe(1);
    unsubscribeA(); // second unsubscribe is harmless
    expect(mock.listenerCount()).toBe(1);

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: valid({ enabled: false }) });
    expect(seenA).toHaveLength(0);
    expect(seenB).toHaveLength(1);

    unsubscribeB();
    expect(mock.listenerCount()).toBe(0);
    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: valid({ enabled: true }) });
    expect(seenB).toHaveLength(1);
  });

  it("rejected chrome.storage promises propagate (getSettings rejects, updateSettings rejects, not silently coerced)", async () => {
    const mock = createChromeStorageMock();
    vi.stubGlobal("chrome", mock.chrome);

    const readFailure = new Error("read failed"); // chrome.runtime.lastError-style rejection payload
    mock.chrome.storage.sync.get = () => Promise.reject(readFailure);
    await expect(getSettings()).rejects.toBe(readFailure);
    await expect(updateSettings({ enabled: false })).rejects.toBe(readFailure);

    mock.chrome.storage.sync.get = () => Promise.resolve({});
    const writeFailure = new Error("QUOTA_BYTES quota exceeded");
    mock.chrome.storage.sync.set = () => Promise.reject(writeFailure);
    await expect(updateSettings({ enabled: false })).rejects.toBe(writeFailure);
  });
});
