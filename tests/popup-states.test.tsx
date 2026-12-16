// Chrome storage is mocked in tests only; production always uses chrome.storage.sync.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/popup/App";
import { messages } from "../src/popup/i18n";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  migrateSettings,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

let mock = createChromeStorageMock();

function stubChrome(initial: Record<string, unknown> = {}): void {
  mock = createChromeStorageMock(initial);
  vi.stubGlobal("chrome", {
    ...mock.chrome,
    runtime: {
      getManifest: () => ({ name: "FACEIT Sidebar Rail", version: "1.0.0" }),
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
  });
}

beforeEach(() => {
  stubChrome();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function checkbox(name: string): HTMLInputElement {
  const element = screen.getByRole("checkbox", { name });
  if (!(element instanceof HTMLInputElement))
    throw new Error(`Not a checkbox: ${name}`);
  return element;
}

function delayInput(name = messages.en.hideDelayLabel): HTMLInputElement {
  const element = screen.getByRole("spinbutton", { name });
  if (!(element instanceof HTMLInputElement))
    throw new Error("Delay input is not a number input");
  return element;
}

function storedSettings(): Settings {
  return migrateSettings(mock.read(SETTINGS_KEY));
}

async function renderEnglish(): Promise<void> {
  render(<App locale="en" />);
  await waitFor(() =>
    expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
  );
}

describe("popup states", () => {
  it("handles empty drafts without losing in-progress input and restores persisted value on blur", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    const delay = delayInput();
    await user.clear(delay);

    expect(delay.value).toBe("");
    expect(storedSettings().hideDelay).toBe(DEFAULT_SETTINGS.hideDelay);

    await user.tab();
    await waitFor(() =>
      expect(delay.value).toBe(String(DEFAULT_SETTINGS.hideDelay)),
    );
    expect(storedSettings().hideDelay).toBe(DEFAULT_SETTINGS.hideDelay);
  });

  it("external change while focused preserves the active draft; blur restores the latest persisted value", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    const delay = delayInput();
    await user.click(delay);
    await user.clear(delay);
    expect(delay.value).toBe("");

    await mock.chrome.storage.sync.set({
      [SETTINGS_KEY]: { ...DEFAULT_SETTINGS, hideDelay: 1500 },
    });
    expect(delay.value).toBe(""); // active edit not destroyed by external write

    await user.tab();
    await waitFor(() => expect(delay.value).toBe("1500"));
    expect(storedSettings().hideDelay).toBe(1500);
  });

  it("handles empty + out-of-range drafts, shows error before clamping persists, clamps low and high on commit", async () => {
    await renderEnglish();
    const delay = delayInput();

    fireEvent.change(delay, { target: { value: "" } });
    expect(delay.value).toBe("");
    expect(storedSettings().hideDelay).toBe(DEFAULT_SETTINGS.hideDelay);

    fireEvent.change(delay, { target: { value: "99999" } });
    expect(delay.getAttribute("aria-invalid")).toBe("true");
    expect(storedSettings().hideDelay).toBe(DEFAULT_SETTINGS.hideDelay);

    fireEvent.blur(delay);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(2000));
    expect(delay.value).toBe("2000");
    expect(delay.getAttribute("aria-invalid")).toBeNull();

    fireEvent.change(delay, { target: { value: "-5" } });
    expect(delay.getAttribute("aria-invalid")).toBe("true");
    expect(storedSettings().hideDelay).toBe(2000);

    fireEvent.blur(delay);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(0));
    expect(delay.value).toBe("0");
  });

  it("keeps arrows clamped to range and adjusts in steps of 50", async () => {
    await renderEnglish();
    const delay = delayInput();

    fireEvent.change(delay, { target: { value: "1950" } });
    await waitFor(() => expect(storedSettings().hideDelay).toBe(1950));

    fireEvent.keyDown(delay, { key: "ArrowUp" });
    await waitFor(() => expect(storedSettings().hideDelay).toBe(2000));
    fireEvent.keyDown(delay, { key: "ArrowUp" });
    expect(storedSettings().hideDelay).toBe(2000);

    fireEvent.keyDown(delay, { key: "ArrowDown" });
    await waitFor(() => expect(storedSettings().hideDelay).toBe(1950));
  });

  it("renders master-off hint + hideDelay disabled but readable with honest copy; restoring re-enables", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    await user.click(checkbox(messages.en.hintLabel));
    await waitFor(() => expect(storedSettings().hint).toBe(false));
    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));

    const hint = checkbox(messages.en.hintLabel);
    const delay = delayInput();
    expect(hint.disabled).toBe(true);
    expect(delay.disabled).toBe(true);
    expect(hint.checked).toBe(false); // persisted value stays readable
    expect(delay.value).toBe(String(DEFAULT_SETTINGS.hideDelay));
    expect(screen.getByText(messages.en.hintDescription)).toBeTruthy();
    expect(screen.getByText(messages.en.hideDelayDescription)).toBeTruthy();
    expect(screen.getByText(messages.en.disabledCopy)).toBeTruthy();
    expect(delay.getAttribute("aria-describedby")).toContain("disabled-copy");
    expect(hint.getAttribute("aria-describedby")).toContain("disabled-copy");

    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(true));
    expect(checkbox(messages.en.hintLabel).disabled).toBe(false);
    expect(delayInput().disabled).toBe(false);
  });

  it("resets DEFAULT_SETTINGS minus version through shared storage + shared version stamping", async () => {
    stubChrome({
      [SETTINGS_KEY]: {
        version: SETTINGS_VERSION,
        enabled: false,
        hint: false,
        hideDelay: 1750,
      },
    });
    render(<App locale="en" />);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(1750));

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: messages.en.resetDefaults }),
    );

    await waitFor(() => expect(storedSettings()).toEqual(DEFAULT_SETTINGS));
    expect(checkbox(messages.en.enabledLabel).checked).toBe(true);
    expect(checkbox(messages.en.hintLabel).checked).toBe(true);
    expect(delayInput().value).toBe(String(DEFAULT_SETTINGS.hideDelay));

    const stored = mock.read(SETTINGS_KEY);
    expect(stored).toEqual(DEFAULT_SETTINGS);
    expect(Object.keys(stored as Record<string, unknown>).sort()).toEqual(
      Object.keys(DEFAULT_SETTINGS).sort(),
    );
    expect((stored as Record<string, unknown>).version).toBe(SETTINGS_VERSION);
  });

  it("shows honest role=alert error when shared storage reads fail", async () => {
    vi.stubGlobal("chrome", {
      storage: {
        sync: {
          get: () => Promise.reject(new Error("nope")),
          set: () => Promise.resolve(),
        },
        onChanged: {
          addListener: () => undefined,
          removeListener: () => undefined,
        },
      },
      runtime: {
        getManifest: () => ({ name: "FACEIT Sidebar Rail", version: "1.0.0" }),
        getURL: (path: string) => `chrome-extension://test/${path}`,
      },
    });

    render(<App locale="en" />);
    expect((await screen.findByRole("alert")).textContent).toContain(
      messages.en.storageFailed,
    );
  });

  it("shows honest role=alert error when shared storage writes fail", async () => {
    stubChrome();
    const chromeGlobal = (globalThis as { chrome: typeof chrome }).chrome;
    vi.stubGlobal("chrome", {
      ...chromeGlobal,
      storage: {
        ...chromeGlobal.storage,
        sync: {
          ...chromeGlobal.storage.sync,
          set: () => Promise.reject(new Error("nope")),
        },
      },
    });

    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    const user = userEvent.setup();
    await user.click(checkbox(messages.en.hintLabel));
    expect((await screen.findByRole("alert")).textContent).toContain(
      messages.en.storageFailed,
    );
  });

  it("renders complete Russian state copy without English leakage", async () => {
    render(<App locale="ru" />);
    await waitFor(() =>
      expect(checkbox(messages.ru.enabledLabel).checked).toBe(true),
    );

    const user = userEvent.setup();
    await user.click(checkbox(messages.ru.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));

    expect(screen.getByText(messages.ru.disabledCopy)).toBeTruthy();
    expect(screen.getByText(messages.ru.sectionSidebar)).toBeTruthy();
    expect(screen.getByText(messages.ru.sectionHint)).toBeTruthy();
    expect(screen.getAllByText(messages.ru.hideDelayUnit)).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: messages.ru.resetDefaults }),
    ).toBeTruthy();
  });

  it("does not truncate the reset label so long locales can wrap", async () => {
    render(<App locale="ru" />);
    await waitFor(() =>
      expect(checkbox(messages.ru.enabledLabel).checked).toBe(true),
    );

    // jsdom has no layout; assert class/structure only, not wrapping geometry.
    const label = screen.getByText(messages.ru.resetDefaults);
    expect(label.classList.contains("truncate")).toBe(false);
    expect(label.classList.contains("min-w-0")).toBe(true);
    expect(label.textContent).toBe(messages.ru.resetDefaults);
  });
});

describe("sidebar side segmented control", () => {
  function radio(name: string): HTMLInputElement {
    const element = screen.getByRole("radio", { name });
    if (!(element instanceof HTMLInputElement))
      throw new Error(`Not a radio: ${name}`);
    return element;
  }

  it("renders Left checked by default in English and persists Right via storage", async () => {
    await renderEnglish();
    const user = userEvent.setup();

    const group = screen.getByRole("radiogroup", {
      name: messages.en.sideLabel,
    });
    expect(group).toBeTruthy();
    expect(radio(messages.en.sideLeft).checked).toBe(true);
    expect(radio(messages.en.sideRight).checked).toBe(false);
    expect(screen.getByText(messages.en.sideDescription)).toBeTruthy();

    await user.click(radio(messages.en.sideRight));
    await waitFor(() => expect(storedSettings().side).toBe("right"));
    expect(radio(messages.en.sideRight).checked).toBe(true);

    await user.click(radio(messages.en.sideLeft));
    await waitFor(() => expect(storedSettings().side).toBe("left"));
  });

  it("renders Russian side labels and persists the choice", async () => {
    render(<App locale="ru" />);
    await waitFor(() =>
      expect(checkbox(messages.ru.enabledLabel).checked).toBe(true),
    );
    const user = userEvent.setup();

    expect(radio(messages.ru.sideLeft).checked).toBe(true);
    await user.click(radio(messages.ru.sideRight));
    await waitFor(() => expect(storedSettings().side).toBe("right"));
    expect(screen.getByText(messages.ru.sideDescription)).toBeTruthy();
  });

  it("disables both radios under master-off with disabledCopy describedby wiring", async () => {
    await renderEnglish();
    const user = userEvent.setup();

    await user.click(radio(messages.en.sideRight));
    await waitFor(() => expect(storedSettings().side).toBe("right"));
    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));

    for (const name of [messages.en.sideLeft, messages.en.sideRight]) {
      const input = radio(name);
      expect(input.disabled).toBe(true);
      expect(input.getAttribute("aria-describedby") ?? "").toContain(
        "disabled-copy",
      );
    }
    // persisted choice survives the disabled render
    expect(radio(messages.en.sideRight).checked).toBe(true);
    expect(screen.getByText(messages.en.disabledCopy)).toBeTruthy();
  });

  it("reset to defaults restores side:left", async () => {
    await renderEnglish();
    const user = userEvent.setup();

    await user.click(radio(messages.en.sideRight));
    await waitFor(() => expect(storedSettings().side).toBe("right"));

    await user.click(
      screen.getByRole("button", { name: messages.en.resetDefaults }),
    );
    await waitFor(() => expect(storedSettings()).toEqual(DEFAULT_SETTINGS));
    expect(radio(messages.en.sideLeft).checked).toBe(true);
  });
});
