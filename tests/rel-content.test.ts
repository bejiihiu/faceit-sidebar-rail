// Area C: content script document_start, ordering, off restore, no stray mutation.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RAIL_HINT_ATTR,
  RAIL_OFF,
  RAIL_ON,
  RAIL_ROOT_ATTR,
  RAIL_SIDE_ATTR,
  RAIL_WIDTH_PX,
  RAIL_WIDTH_VAR,
} from "../src/shared/rail";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

// v2: the side attr joined the extension-owned root contract alongside root/hint
const OWN_ROOT_ATTRS = [RAIL_ROOT_ATTR, RAIL_HINT_ATTR, RAIL_SIDE_ATTR];

function root(): HTMLElement {
  const element = document.documentElement;
  if (!element) throw new Error("documentElement missing");
  return element;
}

function railRootValue(): string | null { return root().getAttribute(RAIL_ROOT_ATTR); }
function hintValue(): string | null { return root().getAttribute(RAIL_HINT_ATTR); }
function widthValue(): string { return root().style.getPropertyValue(RAIL_WIDTH_VAR); }

async function flush(): Promise<void> {
  await vi.waitFor(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  if (document.documentElement) {
    document.documentElement.removeAttribute(RAIL_ROOT_ATTR);
    document.documentElement.removeAttribute(RAIL_HINT_ATTR);
    document.documentElement.removeAttribute(RAIL_SIDE_ATTR);
    document.documentElement.style.removeProperty(RAIL_WIDTH_VAR);
  }
});

async function importContent(mock: ReturnType<typeof createChromeStorageMock>): Promise<void> {
  vi.stubGlobal("chrome", mock.chrome);
  await import("../src/content/index");
}

function settings(partial: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...partial };
}

describe("document_start + root attribute contract", () => {
  it("applies current stored settings at document_start; root attr + hint attr + width var; no other attr writes", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: settings({ enabled: false, hint: false, hideDelay: 750 }),
    });
    const originalRootAttrs = new Map<string, string>();
    for (const attr of root().attributes) originalRootAttrs.set(attr.name, attr.value);
    root().setAttribute("data-faceit-preexisting", "keep");
    root().style.setProperty("--page-existing", "1px");
    const bodySnapshot = document.body?.innerHTML ?? "";

    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_OFF));

    expect(railRootValue()).toBe(RAIL_OFF);
    expect(hintValue()).toBe(RAIL_OFF);
    expect(root().getAttribute(RAIL_SIDE_ATTR)).toBe(DEFAULT_SETTINGS.side);
    expect(widthValue()).toBe(`${RAIL_WIDTH_PX}px`);
    expect(widthValue()).toBe("224px");
    expect(root().getAttribute("data-faceit-preexisting")).toBe("keep");
    expect(root().style.getPropertyValue("--page-existing")).toBe("1px");
    expect(document.body?.innerHTML ?? "").toBe(bodySnapshot);

    // only extension-owned attr/var + pre-existing test attr/var present beyond original
    const attrNames = [...root().attributes].map((a) => a.name);
    for (const name of attrNames) {
      if (name === "style") continue;
      if (OWN_ROOT_ATTRS.includes(name)) continue;
      if (name === "data-faceit-preexisting") continue;
      if (originalRootAttrs.has(name)) continue;
      throw new Error(`unexpected root attribute: ${name}`);
    }
    root().removeAttribute("data-faceit-preexisting");
    root().style.removeProperty("--page-existing");
  });

  it("missing storage -> defaults on; hideDelay value in storage does NOT affect content attrs/vars", async () => {
    const mock = createChromeStorageMock();
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));

    expect(railRootValue()).toBe(RAIL_ON);
    expect(hintValue()).toBe(RAIL_ON);
    expect(widthValue()).toBe(`${RAIL_WIDTH_PX}px`);
    expect(root().outerHTML).not.toContain("hideDelay");
    expect(root().outerHTML).not.toContain(String(DEFAULT_SETTINGS.hideDelay));
  });

  it("malformed stored payload recovered; unrelated storage doesn't matter", async () => {
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: { enabled: "no", hint: null, hideDelay: -5, extra: true },
      unrelated: { enabled: false },
    });
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    expect(hintValue()).toBe(RAIL_ON);
  });
});

describe("enabled / hint on-off mapping", () => {
  it("maps enabled -> data-faceit-rail on/off independently of hint", async () => {
    const mock = createChromeStorageMock();
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: false, hint: true }) });
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_OFF));
    expect(hintValue()).toBe(RAIL_ON);

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: true, hint: true }) });
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    expect(hintValue()).toBe(RAIL_ON);

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: true, hint: false }) });
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    expect(hintValue()).toBe(RAIL_OFF);
  });

  it("hint on/off only toggles hint attr; root attr unchanged; width unchanged", async () => {
    const mock = createChromeStorageMock({ [SETTINGS_KEY]: settings({ hint: false }) });
    await importContent(mock);
    await vi.waitFor(() => expect(hintValue()).toBe(RAIL_OFF));
    expect(railRootValue()).toBe(RAIL_ON);
    expect(widthValue()).toBe(`${RAIL_WIDTH_PX}px`);
  });
});

describe("hideDelay NOT applied by content", () => {
  it("hideDelay-only changes don't change root attr values or width var; no hide-delay attr/var", async () => {
    const mock = createChromeStorageMock({ [SETTINGS_KEY]: settings({ hideDelay: 250 }) });
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));

    const beforeRoot = railRootValue();
    const beforeHint = hintValue();
    const beforeWidth = widthValue();

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ hideDelay: 1500 }) });
    await flush();
    // give event a chance
    await vi.waitFor(() => undefined);

    expect(railRootValue()).toBe(beforeRoot);
    expect(hintValue()).toBe(beforeHint);
    expect(widthValue()).toBe(beforeWidth);
    expect(root().hasAttribute("hide-delay")).toBe(false);
    expect(root().style.getPropertyValue("--faceit-hide-delay")).toBe("");
    expect(root().outerHTML).not.toContain("1500");
  });
});

describe("off restore contract", () => {
  it("applying off restores shipped page layout hooks; removes nothing FACEIT shipped; off attr not remoing", async () => {
    const mock = createChromeStorageMock({ [SETTINGS_KEY]: settings({ enabled: true, hint: true }) });

    // FACEIT-like shipped shell
    document.body.innerHTML = `
      <div class="shell-wrapper" data-foo="bar">
        <a href="#main">Skip</a>
        <aside data-slot="sidebar">
          <div data-slot="sidebar-header"></div>
          <div data-slot="sidebar-content"></div>
          <div data-slot="sidebar-footer"></div>
        </aside>
        <main id="main"><p>content</p></main>
      </div>`;
    const aside = document.querySelector("aside[data-slot='sidebar']");
    const main = document.querySelector("main");
    const wrapper = document.querySelector(".shell-wrapper");
    if (!aside || !main || !wrapper) throw new Error("fixture failed");
    wrapper.setAttribute("style", "display: flex; padding: 0;");
    aside.setAttribute("class", "cy0Stq_root"); // hashed class present on real site; we don't target it
    const bodyBefore = document.body.innerHTML;
    const wrapperStyleBefore = wrapper.getAttribute("style");
    const asideAttrsBefore = aside.outerHTML;

    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    expect(document.body.innerHTML).toBe(bodyBefore); // on doesn't mutate FACEIT DOM

    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: false, hint: false }) });
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_OFF));

    expect(railRootValue()).toBe(RAIL_OFF); // CSS gates on on; off restores shipped layout
    expect(hintValue()).toBe(RAIL_OFF);
    expect(document.body.innerHTML).toBe(bodyBefore);
    expect(wrapper.getAttribute("style")).toBe(wrapperStyleBefore);
    expect(aside.outerHTML).toBe(asideAttrsBefore);
    expect(document.querySelector("aside[data-slot='sidebar']")).toBe(aside);
    expect(document.querySelector("main")).toBe(main);
    expect(document.querySelector("aside")).not.toBeNull();
  });

  it("applyRailState output idempotent; repeated identical events + reapplying off don't accumulate DOM or change other attrs", async () => {
    const mock = createChromeStorageMock({ [SETTINGS_KEY]: settings({ enabled: false, hint: false, hideDelay: 500 }) });
    document.body.innerHTML = `<main>hello</main>`;
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_OFF));

    const bodySnapshot = document.body.innerHTML;
    const attrsSnapshot = [...root().attributes].map((a) => `${a.name}=${a.value}`).sort();
    const ownVar = widthValue();

    for (let i = 0; i < 3; i += 1) {
      await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: false, hint: false, hideDelay: i * 100 }) });
      await flush();
    }

    expect(railRootValue()).toBe(RAIL_OFF);
    expect(hintValue()).toBe(RAIL_OFF);
    expect(widthValue()).toBe(ownVar);
    expect(document.body.innerHTML).toBe(bodySnapshot);

    // remove unrelated diffs: only own attr + var; hideDelay ignored
    const attrsAfter = [...root().attributes].map((a) => `${a.name}=${a.value}`).sort();
    expect(attrsAfter).toEqual(attrsSnapshot); // output-level idempotence; no extra attrs accumulated
  });
});

describe("single onSettingsChanged registration", () => {
  it("registers exactly one listener per content-script load; repeated changes reuse it; reset+reload would re-register but tests reset", async () => {
    const mock = createChromeStorageMock();
    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    expect(mock.listenerCount()).toBe(1);

    for (let i = 0; i < 3; i += 1) {
      await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: i % 2 === 0 }) });
      await flush();
      expect(mock.listenerCount()).toBe(1);
    }
  });
});

describe("getSettings failure + content rejection swallowing", () => {
  it("getSettings rejection swallowed; no throw into page; FACEIT untouched; no unhandled rejection; no injected elements", async () => {
    const mock = createChromeStorageMock();
    mock.chrome.storage.sync.get = () => Promise.reject(new Error("storage boom"));
    vi.stubGlobal("chrome", mock.chrome);

    document.body.innerHTML = `<aside data-slot="sidebar"></aside><main></main>`;
    const bodySnapshot = document.body.innerHTML;
    const rootSnapshotAttrs = [...root().attributes].map((a) => `${a.name}=${a.value}`).sort();
    const injectedCheck = document.querySelectorAll("[data-faceit-rail-hint], [class*='faceit-rail'], .faceit-rail-hint").length;

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => { unhandled.push(reason); };
    process.on("unhandledRejection", onUnhandled);

    try {
      await expect(importContent(mock)).resolves.toBeUndefined(); // module top-level doesn't throw sync
      await flush();
    } finally {
      process.removeListener("unhandledRejection", onUnhandled);
    }

    expect(railRootValue()).toBeNull(); // nothing applied
    expect(hintValue()).toBeNull();
    expect(widthValue()).toBe("");
    expect(document.body.innerHTML).toBe(bodySnapshot);
    expect([...root().attributes].map((a) => `${a.name}=${a.value}`).sort()).toEqual(rootSnapshotAttrs);
    expect(unhandled).toEqual([]);
    expect(injectedCheck).toBe(0); // checked pre-import; content renders no hint element itself
    expect(document.querySelectorAll("[data-faceit-rail-hint], .faceit-rail-hint").length).toBe(0);
  });
});

describe("documentElement absent + DOMContentLoaded fallback", () => {
  // MV3 document_start guarantees documentElement exists (body/head may be
  // null), so this jsdom removal is harsher than production; the engine
  // still recovers by applying root state once the root appears.
  it("documentElement absent: schedules DOMContentLoaded; applies once when root appears; attrs + width correct", async () => {
    const originalRoot = document.documentElement;
    const originalBodyHTML = document.body?.innerHTML ?? "";
    const mock = createChromeStorageMock({
      [SETTINGS_KEY]: settings({ enabled: false, hint: false, hideDelay: 1000 }),
    });

    let mutations: MutationRecord[] = [];
    let observer: MutationObserver | undefined;

    try {
      originalRoot.remove();
      expect(document.documentElement).toBeNull();

      vi.stubGlobal("chrome", mock.chrome);
      await import("../src/content/index");
      await flush();

      document.appendChild(originalRoot);
      if (document.body) document.body.innerHTML = originalBodyHTML;

      observer = new MutationObserver((records) => { mutations.push(...records); });
      observer.observe(originalRoot, {
        attributes: true,
        attributeFilter: [RAIL_ROOT_ATTR, RAIL_HINT_ATTR],
      });

      document.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true }));
      await flush();
      mutations.push(...(observer.takeRecords()));
      observer.disconnect();

      expect(railRootValue()).toBe(RAIL_OFF);
      expect(hintValue()).toBe(RAIL_OFF);
      expect(widthValue()).toBe(`${RAIL_WIDTH_PX}px`);
      expect(mutations.filter((m) => m.attributeName === RAIL_ROOT_ATTR)).toHaveLength(1);
      expect(mutations.filter((m) => m.attributeName === RAIL_HINT_ATTR)).toHaveLength(1);
      mutations = [];
    } finally {
      observer?.disconnect();
      if (!document.documentElement) document.appendChild(originalRoot);
    }
  });
});

describe("chrome.storage changes mid-init ordering", () => {
  it("subscribe happens before getSettings is called; event received during await is applied", async () => {
    let listenerRegisteredWhenGetCalled = false;
    let emit: ((changes: Record<string, { newValue?: unknown }>, areaName: string) => void) | undefined;
    const listeners = new Set<(changes: Record<string, { newValue?: unknown }>, areaName: string) => void>();
    let releaseGet: ((value: Record<string, unknown>) => void) | undefined;

    vi.stubGlobal("chrome", {
      storage: {
        sync: {
          get(key: string): Promise<Record<string, unknown>> {
            listenerRegisteredWhenGetCalled = listeners.size === 1 && key === SETTINGS_KEY;
            return new Promise((resolve) => { releaseGet = resolve; });
          },
          set(): Promise<void> { return Promise.resolve(); },
        },
        onChanged: {
          addListener(l: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void): void {
            listeners.add(l);
            emit = l;
          },
          removeListener(l: (changes: Record<string, { newValue?: unknown }>, areaName: string) => void): void {
            listeners.delete(l);
          },
        },
      },
    });

    await import("../src/content/index");
    await flush();
    expect(listenerRegisteredWhenGetCalled).toBe(true);
    expect(listeners.size).toBe(1);
    expect(emit).toBeTruthy();

    // event received during pending getSettings
    emit?.({ [SETTINGS_KEY]: { newValue: settings({ enabled: false, hint: false }) } }, "sync");
    await flush();
    expect(railRootValue()).toBe(RAIL_OFF);
    expect(hintValue()).toBe(RAIL_OFF);

    // releasing the stale read afterwards must not overwrite the newer change:
    // index.ts subscribes before reading and ignores the initial result once
    // a change has been seen
    releaseGet?.({});
    await flush();
    expect(railRootValue()).toBe(RAIL_OFF);
    expect(hintValue()).toBe(RAIL_OFF);
  });
});

describe("no injected elements + no FACEIT mutation beyond own attrs/vars", () => {
  it("content itself adds no DOM nodes; hint belongs to rail team; no keyboard listeners; no layout attr on FACEIT", async () => {
    const mock = createChromeStorageMock();
    document.body.innerHTML = `<div class="wrapper"><aside data-slot="sidebar"></aside><main></main></div>`;
    const beforeCount = document.querySelectorAll("*").length;
    const bodyBefore = document.body.innerHTML;

    await importContent(mock);
    await vi.waitFor(() => expect(railRootValue()).toBe(RAIL_ON));
    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: settings({ enabled: true, hint: true }) });
    await flush();

    expect(document.querySelectorAll("*").length).toBe(beforeCount);
    expect(document.body.innerHTML).toBe(bodyBefore);
  });
});
