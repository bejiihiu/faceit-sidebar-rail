// Chrome storage is mocked in this test file only; there are no production mocks.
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
  migrateSettings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

type ChromeMock = ReturnType<typeof createChromeStorageMock>;

let mock: ChromeMock;

beforeEach(() => {
  mock = createChromeStorageMock();
  vi.stubGlobal("chrome", {
    ...mock.chrome,
    runtime: {
      getManifest: () => ({ name: "FACEIT Sidebar Rail", version: "1.0.0" }),
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
  });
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

function spinbutton(name: string): HTMLInputElement {
  const element = screen.getByRole("spinbutton", { name });
  if (!(element instanceof HTMLInputElement))
    throw new Error(`Not a number input: ${name}`);
  return element;
}

function storedSettings() {
  return migrateSettings(mock.read(SETTINGS_KEY));
}

describe("popup settings", () => {
  it("renders the shell and persisted defaults in English", async () => {
    render(<App locale="en" />);

    expect(
      screen.getByRole("heading", { name: messages.en.title }),
    ).toBeTruthy();
    expect(screen.getByText(messages.en.subtitle)).toBeTruthy();
    expect(screen.getByText(messages.en.sectionSidebar)).toBeTruthy();
    expect(screen.getByText(messages.en.sectionHint)).toBeTruthy();

    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );
    expect(checkbox(messages.en.hintLabel).checked).toBe(true);
    expect(spinbutton(messages.en.hideDelayLabel).value).toBe(
      String(DEFAULT_SETTINGS.hideDelay),
    );
  });

  it("toggles enabled, toggles hint, and edits delay before closing", async () => {
    const user = userEvent.setup();
    render(<App locale="en" />);

    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));
    expect(checkbox(messages.en.enabledLabel).checked).toBe(false);

    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(true));

    await user.click(checkbox(messages.en.hintLabel));
    await waitFor(() => expect(storedSettings().hint).toBe(false));
    expect(checkbox(messages.en.hintLabel).checked).toBe(false);

    const delay = spinbutton(messages.en.hideDelayLabel);
    await user.clear(delay);
    await user.type(delay, "500");
    await user.tab();
    await waitFor(() => expect(storedSettings().hideDelay).toBe(500));
    expect(delay.value).toBe("500");
  });

  it("clamps invalid delay values through shared runtime validation", async () => {
    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    const delay = spinbutton(messages.en.hideDelayLabel);
    fireEvent.change(delay, { target: { value: "99999" } });
    expect(storedSettings().hideDelay).toBe(DEFAULT_SETTINGS.hideDelay);
    fireEvent.blur(delay);
    await waitFor(() => expect(storedSettings().hideDelay).toBe(2000));
    expect(delay.value).toBe("2000");
  });

  it("links to the GitHub repository from the footer in both locales", () => {
    for (const locale of ["en", "ru"] as const) {
      const { unmount } = render(<App locale={locale} />);
      const link = screen.getByRole("link", {
        name: messages[locale].githubLabel,
      });
      expect(link.getAttribute("href")).toBe(
        "https://github.com/bejiihiu/faceit-sidebar-rail",
      );
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noreferrer");
      expect(link.getAttribute("rel")).toContain("noopener");
      // the reset control stays a real button next to the link
      const reset = screen.getByRole("button", {
        name: new RegExp(messages[locale].resetDefaults),
      });
      expect(reset.getAttribute("type")).toBe("button");
      unmount();
    }
  });

  it("renders Russian UI", async () => {
    render(<App locale="ru" />);

    expect(
      screen.getByRole("heading", { name: messages.ru.title }),
    ).toBeTruthy();
    expect(screen.getByText(messages.ru.enabledLabel)).toBeTruthy();
    expect(screen.getByText(messages.ru.hintLabel)).toBeTruthy();
    expect(screen.getByText(messages.ru.hideDelayLabel)).toBeTruthy();
    expect(screen.getByText(messages.ru.sectionSidebar)).toBeTruthy();
    expect(screen.getByText(messages.ru.sectionHint)).toBeTruthy();

    await waitFor(() =>
      expect(checkbox(messages.ru.enabledLabel).checked).toBe(true),
    );
  });
});

describe("popup openDelay field", () => {
  it("renders the default 0 and persists a committed 300", async () => {
    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    const field = spinbutton(messages.en.openDelayLabel);
    expect(field.value).toBe("0");
    expect(field.value).toBe(String(DEFAULT_SETTINGS.openDelay));
    expect(screen.getByText(messages.en.openDelayLabel)).toBeTruthy();
    expect(screen.getByText(messages.en.openDelayDescription)).toBeTruthy();

    fireEvent.change(field, { target: { value: "300" } });
    await waitFor(() => expect(storedSettings().openDelay).toBe(300));
    expect(field.value).toBe("300");
  });

  it("shows the range error for 1001 and clamps to 1000 on blur", async () => {
    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    const field = spinbutton(messages.en.openDelayLabel);
    fireEvent.change(field, { target: { value: "1001" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe(
      messages.en.openDelayRangeError,
    );
    // out-of-range drafts do not persist until commit, like hideDelay
    expect(storedSettings().openDelay).toBe(DEFAULT_SETTINGS.openDelay);

    fireEvent.blur(field);
    await waitFor(() => expect(storedSettings().openDelay).toBe(1000));
    expect(field.value).toBe("1000");
    expect(field.getAttribute("aria-invalid")).toBeNull();
  });

  it("reset returns openDelay to 0 and master-off disables the field", async () => {
    const user = userEvent.setup();
    render(<App locale="en" />);
    await waitFor(() =>
      expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
    );

    const field = spinbutton(messages.en.openDelayLabel);
    fireEvent.change(field, { target: { value: "300" } });
    await waitFor(() => expect(storedSettings().openDelay).toBe(300));

    await user.click(
      screen.getByRole("button", { name: new RegExp(messages.en.resetDefaults) }),
    );
    await waitFor(() => expect(storedSettings().openDelay).toBe(0));
    expect(field.value).toBe("0");
    expect(storedSettings()).toEqual(DEFAULT_SETTINGS);

    await user.click(checkbox(messages.en.enabledLabel));
    await waitFor(() => expect(storedSettings().enabled).toBe(false));
    expect(spinbutton(messages.en.openDelayLabel).disabled).toBe(true);
    expect(
      spinbutton(messages.en.openDelayLabel).getAttribute("aria-describedby") ?? "",
    ).toContain("disabled-copy");
  });
});
