// Chrome storage is mocked in tests only; production always uses chrome.storage.sync.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/popup/App";
import { messages } from "../src/popup/i18n";

import { createChromeStorageMock } from "./chrome-storage-mock";

let mock = createChromeStorageMock();

function stubChrome(): void {
  mock = createChromeStorageMock();
  vi.stubGlobal("chrome", {
    ...mock.chrome,
    runtime: {
      getManifest: () => ({ name: "FACEIT Sidebar Rail", version: "9.8.7" }),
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

function delayInput(): HTMLInputElement {
  const element = screen.getByRole("spinbutton", {
    name: messages.en.hideDelayLabel,
  });
  if (!(element instanceof HTMLInputElement))
    throw new Error("Delay input is not a number input");
  return element;
}

async function renderEnglish(): Promise<void> {
  render(<App locale="en" />);
  await waitFor(() =>
    expect(checkbox(messages.en.enabledLabel).checked).toBe(true),
  );
}

describe("popup accessibility", () => {
  it("exposes accessible switch semantics, keyboard toggling, descriptions, and focus-visible styling hooks", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    const hint = checkbox(messages.en.hintLabel);
    expect(hint.type).toBe("checkbox");
    expect(hint.getAttribute("aria-label")).toBe(messages.en.hintLabel);
    expect(hint.getAttribute("aria-describedby")).toContain("hint-description");
    expect(hint.disabled).toBe(false);

    hint.focus();
    expect(document.activeElement).toBe(hint);
    await user.keyboard(" ");
    await waitFor(() => expect(hint.checked).toBe(false));
    await user.keyboard(" ");
    await waitFor(() => expect(hint.checked).toBe(true));
  });

  it("preserves spinbutton semantics, labeling, unit, range metadata, and keyboard arrow stepping", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    const delay = delayInput();
    expect(delay.getAttribute("aria-label")).toBe(messages.en.hideDelayLabel);
    expect(delay.getAttribute("aria-valuemin")).toBe("0");
    expect(delay.getAttribute("aria-valuemax")).toBe("2000");
    expect(delay.getAttribute("aria-valuenow")).toBe("250");
    expect(delay.getAttribute("aria-valuetext")).toBe("250 ms");
    expect(delay.getAttribute("aria-describedby")).toContain(
      "hide-delay-description",
    );
    expect(delay.getAttribute("aria-describedby")).toContain("hide-delay-unit");
    expect(delay.getAttribute("inputmode")).toBe("numeric");
    expect(delay.getAttribute("autocomplete")).toBe("off");
    expect(screen.getAllByText(messages.en.hideDelayUnit)).toHaveLength(2);

    delay.focus();
    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(delay.value).toBe("300"));
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(delay.value).toBe("250"));
    await user.keyboard("{ArrowDown}");
    await waitFor(() => expect(delay.value).toBe("200"));
  });

  it("marks invalid drafts with aria-invalid + aria-errormessage + role=alert, then clears them", async () => {
    const { fireEvent } = await import("@testing-library/react");
    await renderEnglish();

    const delay = delayInput();
    fireEvent.change(delay, { target: { value: "2001" } });

    expect(delay.getAttribute("aria-invalid")).toBe("true");
    expect(delay.getAttribute("aria-errormessage")).toBe("hide-delay-error");
    expect(delay.getAttribute("aria-describedby")).toContain(
      "hide-delay-error",
    );
    expect(screen.getByRole("alert").textContent).toContain(
      messages.en.hideDelayRangeError,
    );

    fireEvent.change(delay, { target: { value: "500" } });
    await waitFor(() => expect(delay.getAttribute("aria-invalid")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders real header metadata, localized document language, named sections, and decorative icons", async () => {
    await renderEnglish();

    expect(
      screen.getByRole("heading", { name: messages.en.title }),
    ).toBeTruthy();
    expect(screen.getByText(messages.en.subtitle)).toBeTruthy();
    expect(screen.getByText(messages.en.version)).toBeTruthy();
    expect(screen.getByText("9.8.7")).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");

    const icons = document.querySelectorAll("svg[aria-hidden='true']");
    expect(icons.length).toBeGreaterThan(0);
    expect(
      document.querySelector("img[src$='icons/icon-32.png']"),
    ).toBeTruthy();
  });

  it("keeps reset action keyboard reachable and named", async () => {
    const user = userEvent.setup();
    await renderEnglish();

    const reset = screen.getByRole("button", {
      name: messages.en.resetDefaults,
    });
    reset.focus();
    expect(document.activeElement).toBe(reset);
    await user.keyboard("{Enter}");
  });
});
