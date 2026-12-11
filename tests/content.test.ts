// Chrome storage is mocked in this test file only; there are no production mocks.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RAIL_HINT_ATTR,
  RAIL_OFF,
  RAIL_ON,
  RAIL_ROOT_ATTR,
  RAIL_WIDTH_PX,
  RAIL_WIDTH_VAR,
} from "../src/shared/rail";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  type Settings,
} from "../src/shared/settings";

import { createChromeStorageMock } from "./chrome-storage-mock";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.documentElement.removeAttribute(RAIL_ROOT_ATTR);
  document.documentElement.removeAttribute(RAIL_HINT_ATTR);
  document.documentElement.style.removeProperty(RAIL_WIDTH_VAR);
});

describe("content script rail wiring", () => {
  it("applies current settings at document_start, applies width + hint, and reacts to sync changes", async () => {
    const initial: Settings = {
      ...DEFAULT_SETTINGS,
      enabled: false,
      hint: false,
      hideDelay: 750,
    };
    const mock = createChromeStorageMock({ [SETTINGS_KEY]: initial });
    vi.stubGlobal("chrome", mock.chrome);

    await import("../src/content/index");

    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute(RAIL_ROOT_ATTR)).toBe(
        RAIL_OFF,
      );
      expect(document.documentElement.getAttribute(RAIL_HINT_ATTR)).toBe(
        RAIL_OFF,
      );
      expect(
        document.documentElement.style.getPropertyValue(RAIL_WIDTH_VAR),
      ).toBe(`${RAIL_WIDTH_PX}px`);
    });

    const changed: Settings = {
      ...initial,
      enabled: true,
      hint: true,
      hideDelay: 100,
    };
    await mock.chrome.storage.sync.set({ [SETTINGS_KEY]: changed });

    await vi.waitFor(() => {
      expect(document.documentElement.getAttribute(RAIL_ROOT_ATTR)).toBe(
        RAIL_ON,
      );
      expect(document.documentElement.getAttribute(RAIL_HINT_ATTR)).toBe(
        RAIL_ON,
      );
      expect(
        document.documentElement.style.getPropertyValue(RAIL_WIDTH_VAR),
      ).toBe(`${RAIL_WIDTH_PX}px`);
    });
  });
});
