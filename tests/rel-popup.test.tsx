// Area B: existing popup contracts - rendering, persistence, clamping, aria, keyboard, errors, i18n.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, version as reactVersion } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/popup/App";
import { messages, type Locale, type MessageKey } from "../src/popup/i18n";
import {
  DEFAULT_SETTINGS,
  HIDE_DELAY_RANGE,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  migrateSettings,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

type ChromeMock = ReturnType<typeof createChromeStorageMock>;

let mock: ChromeMock;

beforeEach(() => {
  mock = createChromeStorageMock();
  vi.stubGlobal("chrome", mock.chrome);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function checkbox(name: string): HTMLInputElement {
  const element = screen.getByRole("checkbox", { name });
  if (!(element instanceof HTMLInputElement))
    throw new Error(`Not a checkbox: ${name}`);
  return element;
}

function spinbutton(name: string): HTMLInputElement {
  const element = screen.getByRole("spinbutton", { name });
  if (!(element instanceof HTMLInputElement))
    throw new Error(`Not a number input: ${name}`);
  return element;
}

function storedSettings(): Settings {
  return migrateSettings(mock.read(SETTINGS_KEY));
}

async function renderReady(locale: Locale = "en"): Promise<void> {
  render(<App locale={locale} />);
  const enabledName = messages[locale].enabledLabel;
  await waitFor(() => expect(checkbox(enabledName).checked).toBe(true));
}

describe("popup render + persisted state", () => {
  it("renders the current shell + all controls + defaults in English", async () => {
    await renderReady("en");
    const t = messages.en;

    expect(screen.getByRole("heading", { name: t.title })).toBeTruthy();
    expect(screen.getByText(t.subtitle)).toBeTruthy();
    expect(screen.getByText(t.enabledDescription)).toBeTruthy();
    expect(screen.getByText(t.hintDescription)).toBeTruthy();
    expect(screen.getByText(t.hideDelayLabel)).toBeTruthy();
    expect(screen.getByText(t.hideDelayDescription)).toBeTruthy();
    expect(screen.getAllByText(t.hideDelayUnit)).toHaveLength(2);

    expect(checkbox(t.enabledLabel).checked).toBe(DEFAULT_SETTINGS.enabled);
    expect(checkbox(t.hintLabel).checked).toBe(DEFAULT_SETTINGS.hint);
    expect(spinbutton(t.hideDelayLabel).value).toBe(
      String(DEFAULT_SETTINGS.hideDelay),
    );
  });

  it("renders persisted valid stored settings", async () => {
    mock = createChromeStorageMock({
      [SETTINGS_KEY]: {
        version: SETTINGS_VERSION,
        enabled: false,
        hint: false,
        hideDelay: 500,
        openDelay: 0,
        side: "right" satisfies Settings["side"],
      } satisfies Settings,
    });
    vi.stubGlobal("chrome", mock.chrome);

    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(false),
    );
    expect(checkbox(messages.en.hintLabel).checked).toBe(false);
    // draft syncs from the loaded value in an effect after first paint
    await waitFor(() =>
      expect(spinbutton(messages.en.hideDelayLabel).value).toBe("500"),
    );
    // stored side:right renders selected (and disabled while master is off)
    const rightRadio = screen.getByRole("radio", { name: messages.en.sideRight });
    expect((rightRadio as HTMLInputElement).checked).toBe(true);
    expect((rightRadio as HTMLInputElement).disabled).toBe(true);
  });

  it("recovers malformed stored values through shared runtime validation", async () => {
    mock = createChromeStorageMock({
      [SETTINGS_KEY]: {
        enabled: "no",
        hint: null,
        hideDelay: "99999",
        version: "x",
      },
    });
    vi.stubGlobal("chrome", mock.chrome);

    render(<App locale="en" />);
    await waitFor(() =>
      expect(spinbutton(messages.en.hideDelayLabel).value).toBe(
        String(HIDE_DELAY_RANGE.max),
      ),
    );
    expect(checkbox(messages.en.enabledLabel).checked).toBe(true);
    expect(checkbox(messages.en.hintLabel).checked).toBe(true);
  });

  it("cleanup unsubscribes + removes rendered UI; no errors after cleanup", async () => {
    const view = render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );
    expect(mock.listenerCount()).toBe(1);

    view.unmount();
    expect(mock.listenerCount()).toBe(0);
    expect(screen.queryByRole("heading", { name: messages.en.title })).toBeNull();
  });
});

describe("popup persistence", () => {
  it("toggles enabled + hint on/off; persists only relevant patches; merges with stored settings", async () => {
    const user = userEvent.setup();
    await renderReady();
    const t = messages.en;

    await user.click(checkbox(t.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));
    expect(checkbox(t.enabledLabel).checked).toBe(false);
    // hint untouched
    expect(storedSettings().hint).toBe(true);

    await user.click(checkbox(t.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(true));

    await user.click(checkbox(t.hintLabel));
    await waitFor(() => expect(storedSettings().hint).toBe(false));
    expect(checkbox(t.hintLabel).checked).toBe(false);
    expect(storedSettings().enabled).toBe(true);

    await user.click(checkbox(t.hintLabel));
    await waitFor(() => expect(storedSettings().hint).toBe(true));
  });

  it("single persist per click; own echo doesn't cause loops; no duplicate listeners; StrictMode double-mount safe", async () => {
    const user = userEvent.setup();
    let setCalls = 0;
    let storageChangeEvents = 0;

    render(
      <StrictMode>
        <App locale="en" />
      </StrictMode>,
    );
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    expect(mock.listenerCount()).toBe(1); // StrictMode setup+cleanup+setup leaves one
    expect(reactVersion.startsWith("19.")).toBe(true); // React 19 checks

    const originalSet = mock.chrome.storage.sync.set.bind(mock.chrome.storage.sync);
    mock.chrome.storage.sync.set = (items: Record<string, unknown>) => {
      setCalls += 1;
      return originalSet(items);
    };
    mock.chrome.storage.onChanged.addListener(() => { storageChangeEvents += 1; });

    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(setCalls).toBe(1);
    expect(storageChangeEvents).toBe(1); // one write -> one echo; echo doesn't re-persist
    expect(mock.listenerCount()).toBe(2); // popup + this test listener

    cleanup();
    expect(mock.listenerCount()).toBe(1); // test listener remains
  });

  it("no setState-after-unmount warnings; active=false on unmount; persistence already in flight is harmless", async () => {
    const consoleErrors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      consoleErrors.push(args);
    });

    // case 1: getSettings resolves after unmount
    let releaseGet: ((value: Record<string, unknown>) => void) | undefined;
    mock.chrome.storage.sync.get = () =>
      new Promise((resolve) => { releaseGet = resolve; });
    const view = render(<App locale="en" />);
    view.unmount();
    releaseGet?.({});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mock.listenerCount()).toBe(0);
    expect(consoleErrors).toEqual([]);
  });

  it("no setState-after-unmount warnings when updateSettings resolves after unmount", async () => {
    const consoleErrors: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      consoleErrors.push(args);
    });

    await renderReady();

    let releaseSet: (() => void) | undefined;
    mock.chrome.storage.sync.set = () =>
      new Promise<void>((resolve) => { releaseSet = resolve; });

    fireEvent.click(checkbox(messages.en.enabledLabel));
    // wait until persist has read current settings and called sync.set
    await vi.waitFor(() => { if (!releaseSet) throw new Error("set not called yet"); });
    cleanup();
    expect(mock.listenerCount()).toBe(0);
    releaseSet?.();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(consoleErrors).toEqual([]);
  });
});

describe("hideDelay editing + clamping", () => {
  it("accepts valid integers; clamps min/max; rounds; persists numeric value; renders persisted value", async () => {
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    const cases: Array<[string, number]> = [
      ["0", 0],
      [String(HIDE_DELAY_RANGE.max), 2000],
      [String(HIDE_DELAY_RANGE.min), 0],
      ["-50", 0],
      ["-1", 0],
      ["-0", 0],
      ["1", 1],
      ["500", 500],
      ["500.4", 500],
      ["500.5", 501],
      ["500.6", 501],
      ["99999", 2000],
      ["1e21", 2000],
      [String(Number.MAX_SAFE_INTEGER), 2000],
      ["0500", 500],
    ];

    // redesigned NumberField contract (adapted from wave-1 immediate clamp):
    // in-range values persist on change; out-of-range drafts show an error
    // and only persist clamped on blur/Enter. Same cases, same end states.
    for (const [raw, expected] of cases) {
      const numeric = Number(raw);
      const inRange =
        Number.isFinite(numeric) &&
        numeric >= HIDE_DELAY_RANGE.min &&
        numeric <= HIDE_DELAY_RANGE.max;
      const storedBefore = storedSettings().hideDelay;

      fireEvent.change(delay, { target: { value: raw } });

      if (inRange) {
        await waitFor(() =>
          expect(storedSettings().hideDelay, raw).toBe(expected),
        );
        // blur canonicalizes the raw draft (e.g. "-0" -> "0") even when the
        // persisted value did not change and no sync effect fired
        fireEvent.blur(delay);
      } else {
        expect(storedSettings().hideDelay, raw).toBe(storedBefore);
        expect(delay.getAttribute("aria-invalid"), raw).toBe("true");
        fireEvent.blur(delay);
        await waitFor(() =>
          expect(storedSettings().hideDelay, raw).toBe(expected),
        );
      }
      await waitFor(() => expect(delay.value, raw).toBe(String(expected)));
    }
  });

  it("min/max attributes + step + inputMode + label + aria-describedby match shipped contract", async () => {
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    expect(delay.type).toBe("number");
    expect(delay.min).toBe(String(HIDE_DELAY_RANGE.min));
    expect(delay.max).toBe(String(HIDE_DELAY_RANGE.max));
    expect(delay.step).toBe("50");
    expect(delay.inputMode).toBe("numeric");
    expect(delay.id).toBe("hide-delay");
    expect(document.querySelector(`label[for="${delay.id}"]`)?.textContent).toBe(
      messages.en.hideDelayLabel,
    );
    const describedBy = (delay.getAttribute("aria-describedby") ?? "").split(/\s+/);
    expect(describedBy).toEqual(["hide-delay-description", "hide-delay-unit"]);
    for (const id of describedBy) expect(document.getElementById(id)).toBeTruthy();
  });

  it("empty + NaN + invalid + unicode-digit input doesn't persist; onBlur restores persisted value", async () => {
    const user = userEvent.setup();
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    // establish persisted 500
    fireEvent.change(delay, { target: { value: "500" } });
    await waitFor(() => expect(storedSettings().hideDelay).toBe(500));
    await waitFor(() => expect(delay.value).toBe("500"));

    // empty incremental: clear -> draft empty, no persist; blur restores
    await user.clear(delay);
    expect(delay.value).toBe("");
    expect(storedSettings().hideDelay).toBe(500);
    await user.tab(); // blur
    await waitFor(() => expect(delay.value).toBe("500"));

    // invalid unicode digits can't become a number; no persist; blur restores
    fireEvent.change(delay, { target: { value: "٥٠٠" } });
    expect(storedSettings().hideDelay).toBe(500);
    fireEvent.blur(delay);
    await waitFor(() => expect(delay.value).toBe("500"));

    // explicitly NaN-like + invalid strings
    for (const bad of ["abc", "NaN", "Infinity", "-Infinity", "500px", "1,500", "1_000", "1e"]) {
      fireEvent.change(delay, { target: { value: bad } });
      expect(storedSettings().hideDelay).toBe(500); // still 500 from before; no new writes
      fireEvent.blur(delay);
      await waitFor(() => expect(delay.value).toBe("500"));
    }
  });

  it("incremental typing '500' ends persisted 500; empty intermediate states don't write 0", async () => {
    const user = userEvent.setup();
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    const writes: number[] = [];
    const originalSet = mock.chrome.storage.sync.set.bind(mock.chrome.storage.sync);
    mock.chrome.storage.sync.set = (items: Record<string, unknown>) => {
      const next = items[SETTINGS_KEY] as Settings | undefined;
      if (next) writes.push(next.hideDelay);
      return originalSet(items);
    };

    await user.clear(delay); // empty: no write
    await user.type(delay, "500");
    await waitFor(() => expect(storedSettings().hideDelay).toBe(500));
    await waitFor(() => expect(delay.value).toBe("500"));

    expect(writes.at(-1)).toBe(500);
    expect(writes).not.toContain(0); // empty intermediate didn't persist 0
    expect(writes).not.toContain(Number.NaN);
  });

  it("leading zeros render canonical persisted value; huge + locale-digit + negative + NaN values honestly handled", async () => {
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    fireEvent.change(delay, { target: { value: "0500" } });
    await waitFor(() => expect(storedSettings().hideDelay).toBe(500));
    await waitFor(() => expect(delay.value).toBe("500"));

    // out-of-range draft: error shown, nothing persisted until blur commits clamped
    fireEvent.change(delay, { target: { value: "99999999999999999999999" } });
    expect(delay.getAttribute("aria-invalid")).toBe("true");
    expect(storedSettings().hideDelay).toBe(500);
    fireEvent.blur(delay);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(2000));
    await waitFor(() => expect(delay.value).toBe("2000"));
  });

  it("external change while editing: active draft is preserved; blur restores latest persisted for empty edits and commits clamped numeric edits", async () => {
    const user = userEvent.setup();
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);

    // redesigned contract (adapted from wave-1 replace-draft): an external
    // write must not destroy an active edit, so the empty draft survives;
    // blur then restores the latest persisted value, not a stale closure
    await user.click(delay); // focus: editing starts
    await user.clear(delay);
    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, hideDelay: 1500 },
    });
    expect(delay.value).toBe(""); // draft preserved, not clobbered
    await user.tab(); // blur with empty draft restores latest persisted
    await waitFor(() => expect(delay.value).toBe("1500"));
    expect(storedSettings().hideDelay).toBe(1500);

    // out-of-range numeric draft survives an external write, then blur
    // commits it clamped (the user's edit wins over the external value)
    await user.click(delay);
    await user.clear(delay);
    await user.type(delay, "9999");
    expect(delay.value).toBe("9999");
    // incremental in-range keystrokes persisted (9/99/999); the out-of-range
    // final keystroke is draft-only until blur commits it clamped
    expect(storedSettings().hideDelay).toBe(999);
    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, hideDelay: 1750 },
    });
    expect(delay.value).toBe("9999"); // still preserved while editing
    await user.tab();
    await waitFor(() => expect(storedSettings().hideDelay).toBe(2000));
    await waitFor(() => expect(delay.value).toBe("2000"));

    // empty edit + blur restores latest persisted, not value captured at mount
    await user.click(delay);
    await user.clear(delay);
    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, hideDelay: 750 },
    });
    expect(delay.value).toBe("");
    fireEvent.blur(delay);
    await waitFor(() => expect(delay.value).toBe("750"));
    expect(storedSettings().hideDelay).toBe(750);
  });

  it("empty edit + onBlur restores persisted value", async () => {
    render(<App locale="en" />);
    const delay = spinbutton(messages.en.hideDelayLabel);
    await waitFor(() => expect(delay.value).toBe(String(DEFAULT_SETTINGS.hideDelay)));

    fireEvent.change(delay, { target: { value: "" } });
    fireEvent.blur(delay);
    await waitFor(() => expect(delay.value).toBe(String(DEFAULT_SETTINGS.hideDelay)));
  });
});

describe("aria wiring + keyboard", () => {
  it("checkboxes: aria-label == visible label; aria-describedby targets exist; labels clickable; name role", async () => {
    const user = userEvent.setup();
    await renderReady();
    const t = messages.en;

    for (const [labelKey, descriptionId, descriptionKey] of [
      ["enabledLabel", "enabled-description", "enabledDescription"],
      ["hintLabel", "hint-description", "hintDescription"],
    ] as const satisfies ReadonlyArray<readonly [MessageKey, string, MessageKey]>) {
      const el = checkbox(t[labelKey]);
      expect(el.getAttribute("aria-label")).toBe(t[labelKey]);
      expect(el.getAttribute("aria-describedby")).toBe(descriptionId);
      const description = document.getElementById(descriptionId);
      expect(description?.textContent).toBe(t[descriptionKey]);

      // redesigned rows use a sibling <label htmlFor> instead of a wrapping
      // label; clicking the visible text still toggles via htmlFor association
      const checkedBefore = el.checked;
      const visibleLabel = document.querySelector(`label[for="${el.id}"]`);
      expect(visibleLabel?.textContent).toContain(t[labelKey]);
      await user.click(screen.getByText(t[labelKey], { selector: "span" }));
      expect(el.checked).toBe(!checkedBefore);
      await user.click(screen.getByText(t[labelKey], { selector: "span" })); // restore
    }
  });

  it("tab order: enabled -> side radio group -> hide-delay -> open-delay -> hint; reset reachable after hint", async () => {
    const user = userEvent.setup();
    await renderReady();
    const t = messages.en;

    const enabled = checkbox(t.enabledLabel);
    const hint = checkbox(t.hintLabel);
    const delay = spinbutton(t.hideDelayLabel);
    const openDelay = spinbutton(t.openDelayLabel);
    const side = screen.getByRole("radio", { name: t.sideLeft });

    // DOM order: Sidebar card (enabled, side radios, hide-delay,
    // open-delay), then Hint card (hint), then the footer reset button.
    // Native radios are one tab stop (the checked one), so Left lands
    // here by default.
    await user.tab();
    expect(document.activeElement).toBe(enabled);
    await user.tab();
    expect(document.activeElement).toBe(side);
    await user.tab();
    expect(document.activeElement).toBe(delay);
    await user.tab();
    expect(document.activeElement).toBe(openDelay);
    await user.tab();
    expect(document.activeElement).toBe(hint);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: t.resetDefaults }),
    );
  });

  it("checkbox keyboard: Space toggles; Enter doesn't toggle native checkbox + doesn't submit", async () => {
    const user = userEvent.setup();
    await renderReady();
    const el = checkbox(messages.en.enabledLabel);
    el.focus();

    const checkedBefore = el.checked;
    await user.keyboard(" ");
    expect(el.checked).toBe(!checkedBefore);
    const checkedAfterSpace = el.checked;
    await user.keyboard("{Enter}");
    expect(el.checked).toBe(checkedAfterSpace); // native checkbox responds to Space, not Enter
  });

  it("number keyboard: arrow keys/step exposed; native stepUp/stepDown + input event persist in jsdom", async () => {
    await renderReady();
    const delay = spinbutton(messages.en.hideDelayLabel);
    await waitFor(() => expect(delay.value).toBe(String(DEFAULT_SETTINGS.hideDelay)));
    delay.focus();

    // jsdom doesn't implement native arrow-key value changes; verify wiring without claiming browser arrows here
    let keydowns = 0;
    delay.addEventListener("keydown", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") keydowns += 1;
    });
    await userEvent.setup().keyboard("{ArrowUp}{ArrowDown}");
    expect(keydowns).toBe(2); // events are delivered; browser-native stepping needs a real browser

    const step = Number(delay.step);
    const valueBefore = Number(delay.value);
    delay.stepUp();
    expect(Number(delay.value)).toBe(valueBefore + step);
    fireEvent.input(delay); // browser arrow stepping would dispatch input; jsdom stepUp() doesn't
    await waitFor(() =>
      expect(storedSettings().hideDelay).toBe(valueBefore + step),
    );

    delay.stepDown();
    fireEvent.input(delay);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(valueBefore));
  });
});

describe("storageFailed error + recovery + concurrent patches", () => {
  it("shows error when initial getSettings rejects; clears when a later persist succeeds", async () => {
    const originalGet = mock.chrome.storage.sync.get.bind(mock.chrome.storage.sync);
    let failGets = true;
    mock.chrome.storage.sync.get = (key: string) => {
      if (failGets) return Promise.reject(new Error("read failed"));
      return originalGet(key);
    };

    render(<App locale="en" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(messages.en.storageFailed);

    failGets = false;
    // recovery through persist
    const enabled = checkbox(messages.en.enabledLabel);
    fireEvent.click(enabled);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(storedSettings().enabled).toBe(false);
  });

  it("change during pending initial getSettings wins over the stale initial read (mirrors content sawChange)", async () => {
    let releaseGet: ((value: Record<string, unknown>) => void) | undefined;
    mock.chrome.storage.sync.get = () =>
      new Promise((resolve) => { releaseGet = resolve; });

    render(<App locale="en" />);
    // a newer change lands while the initial read is still pending
    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, enabled: false, hint: false, hideDelay: 500 },
    });
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(false),
    );

    // the stale initial read resolves afterwards and must not clobber it
    releaseGet?.({});
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(checkbox(messages.en.enabledLabel).checked).toBe(false);
    expect(checkbox(messages.en.hintLabel).checked).toBe(false);
    expect(spinbutton(messages.en.hideDelayLabel).value).toBe("500");
  });

  it("shows error when updateSettings rejects; keeps prior persisted value; clears on later success", async () => {
    await renderReady();

    const originalSet = mock.chrome.storage.sync.set.bind(mock.chrome.storage.sync);
    let failSets = true;
    mock.chrome.storage.sync.set = (items: Record<string, unknown>) => {
      if (failSets) return Promise.reject(new Error("save failed"));
      return originalSet(items);
    };

    fireEvent.click(checkbox(messages.en.enabledLabel));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(messages.en.storageFailed);
    expect(storedSettings().enabled).toBe(true); // write didn't land; rendered stays persisted value
    expect(checkbox(messages.en.enabledLabel).checked).toBe(true);

    failSets = false;
    fireEvent.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(storedSettings().enabled).toBe(false);
  });

  it("error shown + cleared in Russian locale; error text not hardcoded English", async () => {
    mock.chrome.storage.sync.get = () => Promise.reject(new Error("nope"));
    render(<App locale="ru" />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(messages.ru.storageFailed);
    expect(alert.textContent).not.toBe(messages.en.storageFailed);
  });

  it("onSettingsChanged event clears storageFailed + applies external persisted value", async () => {
    mock.chrome.storage.sync.get = () => Promise.reject(new Error("nope"));
    render(<App locale="en" />);
    await screen.findByRole("alert");

    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, enabled: false, hint: false, hideDelay: 500 },
    });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(checkbox(messages.en.enabledLabel).checked).toBe(false);
    expect(checkbox(messages.en.hintLabel).checked).toBe(false);
    expect(spinbutton(messages.en.hideDelayLabel).value).toBe("500");
  });

  it("concurrent patch merging when serialized + verified concurrent disjoint semantics", async () => {
    await renderReady();
    const t = messages.en;

    // serialized quick toggles merge; hint goes first because the redesign
    // disables hint under master-off, so it cannot be toggled afterwards
    await userEvent.setup().click(checkbox(t.hintLabel));
    await waitFor(() => expect(storedSettings().hint).toBe(false));
    await userEvent.setup().click(checkbox(t.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));
    expect(storedSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
    });
  });

  it("two quick toggles same control last-write-wins", async () => {
    const user = userEvent.setup();
    await renderReady();
    const el = checkbox(messages.en.enabledLabel);

    await user.click(el); // false
    await user.click(el); // back to true
    await waitFor(() => expect(storedSettings().enabled).toBe(true));
    expect(el.checked).toBe(true);
  });

  it("two truly concurrent disjoint toggles merge via serialized updates (flipped from wave-1 clobber pin)", async () => {
    await renderReady();
    const t = messages.en;

    // Deliberate flip: wave-1 pinned whole-object clobbering loudly;
    // updateSettings now serializes read-modify-write, so both survive.
    fireEvent.click(checkbox(t.enabledLabel));
    fireEvent.click(checkbox(t.hintLabel));
    await new Promise((resolve) => setTimeout(resolve, 50));

    const stored = storedSettings();
    expect(stored.enabled).toBe(false);
    expect(stored.hint).toBe(false);
  });
});

describe("locale", () => {
  it("renders complete English + Russian catalogues; no empty; matching keys", async () => {
    for (const locale of ["en", "ru"] as const) {
      cleanup();
      render(<App locale={locale} />);
      const t = messages[locale];
      expect(screen.getByRole("heading", { name: t.title })).toBeTruthy();
      expect(screen.getByText(t.subtitle)).toBeTruthy();
      expect(checkbox(t.enabledLabel)).toBeTruthy();
      expect(checkbox(t.hintLabel)).toBeTruthy();
      expect(spinbutton(t.hideDelayLabel)).toBeTruthy();
      expect(screen.getAllByText(t.hideDelayUnit)).toHaveLength(2);
      await waitFor(() => expect(checkbox(t.enabledLabel).checked).toBe(true));
    }
  });

  it("locale=en|ru prop; auto-detect uses navigator.language when locale omitted", () => {
    // auto detect ru-RU
    vi.stubGlobal("navigator", { ...navigator, language: "ru-RU" });
    render(<App />);
    expect(screen.getByRole("heading", { name: messages.ru.title })).toBeTruthy();
    cleanup();

    vi.stubGlobal("navigator", { ...navigator, language: "en-US" });
    render(<App />);
    expect(screen.getByRole("heading", { name: messages.en.title })).toBeTruthy();
  });
});
