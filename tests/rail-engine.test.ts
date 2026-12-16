import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Settings } from "../src/shared/settings";
import { DEFAULT_SETTINGS } from "../src/shared/settings";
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
  RAIL_HINT_HOST_ATTR,
  RAIL_OPEN_ATTR,
  RAIL_SHELL_ATTR,
  RAIL_WRAPPER_ATTR,
  clampHideDelay,
  clampOpenDelay,
  createRailEngine,
  findRailParts,
  getOpenPopups,
  isInsideTarget,
  type RailEngine,
} from "../src/content/rail-engine";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const CAN_HOVER_QUERY = "(hover: hover) and (pointer: fine)";

type PointerOptions = {
  clientX?: number;
  clientY?: number;
  pointerType?: string;
};

type Fixture = {
  aside: HTMLElement;
  wrapper: HTMLElement;
  shell: HTMLElement;
  main: HTMLElement;
  button: HTMLButtonElement;
};

function settings(patch: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...patch };
}

function appendFixture(): Fixture {
  const shell = document.createElement("div");
  shell.style.display = "grid";

  const wrapper = document.createElement("div");
  const aside = document.createElement("aside");
  aside.setAttribute("data-slot", "sidebar");

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Inside";
  aside.append(button);

  const skipLink = document.createElement("a");
  skipLink.href = "#content";
  skipLink.textContent = "Skip";
  wrapper.append(skipLink, aside);

  const banner = document.createElement("div");
  const main = document.createElement("main");
  shell.append(wrapper, banner, main);
  document.body.append(shell);

  return { aside, wrapper, shell, main, button };
}

function pointerMove(
  target: EventTarget,
  clientX = 0,
  options: PointerOptions = {},
): Event {
  const event = new Event("pointermove", { bubbles: true, cancelable: true });
  Object.assign(event, {
    clientX,
    clientY: options.clientY ?? 100,
    pointerType: options.pointerType ?? "mouse",
  });
  target.dispatchEvent(event);
  return event;
}

function focusIn(target: EventTarget): Event {
  const event = new FocusEvent("focusin", { bubbles: true });
  target.dispatchEvent(event);
  return event;
}

function focusOut(target: EventTarget, relatedTarget: EventTarget | null): Event {
  const event = new FocusEvent("focusout", { bubbles: true, relatedTarget });
  target.dispatchEvent(event);
  return event;
}

function pointerDown(
  target: EventTarget,
  clientX = 0,
  options: PointerOptions = {},
): Event {
  const event = new Event("pointerdown", { bubbles: true, cancelable: true });
  Object.assign(event, {
    clientX,
    clientY: options.clientY ?? 100,
    pointerType: options.pointerType ?? "mouse",
  });
  target.dispatchEvent(event);
  return event;
}

function keyDown(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

function mockCanHover(matches: boolean): () => void {
  const original = window.matchMedia?.bind(window) ?? null;
  window.matchMedia = (query: string): MediaQueryList => ({
    media: query,
    matches: query === CAN_HOVER_QUERY ? matches : false,
    onchange: null,
    addEventListener(): void {},
    removeEventListener(): void {},
    addListener(): void {},
    removeListener(): void {},
    dispatchEvent(): boolean {
      return true;
    },
  });
  return () => {
    if (original) window.matchMedia = original;
    else Reflect.deleteProperty(window, "matchMedia");
  };
}

function clickHint(host: HTMLElement | null): void {
  host?.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true }),
  );
}

function mount(
  patch: Partial<Settings> = {},
  rootDocument: Document = document,
  win: Window = window,
): RailEngine {
  const engine = createRailEngine(rootDocument, win);
  engine.setSettings(settings(patch));
  return engine;
}

function hintHost(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${RAIL_HINT_HOST_ATTR}]`);
}

function openPopup(): HTMLElement {
  const popup = document.createElement("div");
  popup.setAttribute("role", "dialog");
  popup.setAttribute("data-open", "");
  document.body.append(popup);
  return popup;
}

beforeEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute(RAIL_ROOT_ATTR);
  document.documentElement.removeAttribute(RAIL_HINT_ATTR);
  document.documentElement.removeAttribute(RAIL_SIDE_ATTR);
  document.documentElement.removeAttribute(RAIL_OPEN_ATTR);
  document.documentElement.style.removeProperty(RAIL_WIDTH_VAR);
  vi.useFakeTimers();
});

afterEach(() => {
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("rail discovery + tagging", () => {
  it("finds the stable aside, its parent wrapper, and the grid/flex shell containing main", () => {
    const fixture = appendFixture();

    expect(findRailParts(document)).toEqual({
      sidebar: fixture.aside,
      wrapper: fixture.wrapper,
      shell: fixture.shell,
    });

    const engine = mount({ enabled: true });
    expect(fixture.wrapper.getAttribute(RAIL_WRAPPER_ATTR)).toBe(RAIL_ON);
    expect(fixture.shell.getAttribute(RAIL_SHELL_ATTR)).toBe(RAIL_ON);
    expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_OFF);
    expect(document.documentElement.getAttribute(RAIL_ROOT_ATTR)).toBe(RAIL_ON);
    expect(document.documentElement.getAttribute(RAIL_HINT_ATTR)).toBe(RAIL_ON);
    expect(document.documentElement.style.getPropertyValue(RAIL_WIDTH_VAR)).toBe(
      `${RAIL_WIDTH_PX}px`,
    );

    engine.destroy();
  });

  it("uses the sidebar's real measured width when it is available", () => {
    const fixture = appendFixture();
    vi.spyOn(fixture.aside, "getBoundingClientRect").mockReturnValue(
      new DOMRect(4, 4, 237, 800),
    );

    const engine = mount({ enabled: true });

    expect(document.documentElement.style.getPropertyValue(RAIL_WIDTH_VAR)).toBe(
      "237px",
    );
    engine.destroy();
  });

  it("is a silent no-op on /store and pages without the sidebar", () => {
    const other = document.createElement("main");
    document.body.append(other);

    const engine = mount({ enabled: true, hint: true });
    pointerMove(document, 0);
    focusIn(other);
    vi.runAllTimers();

    expect(findRailParts(document)).toBeNull();
    expect(hintHost()).toBeNull();
    expect(document.querySelector(`[${RAIL_WRAPPER_ATTR}]`)).toBeNull();
    expect(document.querySelector(`[${RAIL_SHELL_ATTR}]`)).toBeNull();
    expect(other.hasAttribute(RAIL_OPEN_ATTR)).toBe(false);

    engine.destroy();
  });
});

describe("hover state + hideDelay", () => {
  it("clamps hideDelay to integer milliseconds in 0..2000", () => {
    expect(clampHideDelay(-1)).toBe(0);
    expect(clampHideDelay(0)).toBe(0);
    expect(clampHideDelay(250)).toBe(250);
    expect(clampHideDelay(2000)).toBe(2000);
    expect(clampHideDelay(2001)).toBe(2000);
    expect(clampHideDelay(Number.NaN)).toBe(0);
  });

  for (const hideDelay of [0, 250, 2000]) {
    it(`opens on left edge and closes after hideDelay=${hideDelay}`, () => {
      const fixture = appendFixture();
      const engine = mount({ enabled: true, hideDelay });

      const edgeEvent = pointerMove(document, 0);
      expect(edgeEvent.defaultPrevented).toBe(false);
      expect(engine.isOpen()).toBe(true);
      expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_ON);

      pointerMove(fixture.main, 600);
      expect(engine.isOpen()).toBe(hideDelay === 0 ? false : true);

      if (hideDelay > 0) {
        vi.advanceTimersByTime(hideDelay - 1);
        expect(engine.isOpen()).toBe(true);
        vi.advanceTimersByTime(1);
      }

      expect(engine.isOpen()).toBe(false);
      expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_OFF);
      engine.destroy();
    });
  }

  it("cancels a pending close when the pointer re-enters inside", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(document, 0);
    pointerMove(fixture.main, 600);
    vi.advanceTimersByTime(100);
    pointerMove(fixture.aside, 20);
    vi.advanceTimersByTime(1000);

    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("opens on any legitimate content at x=0 because no invisible full-height hotzone is added", () => {
    const fixture = appendFixture();
    fixture.main.getBoundingClientRect = () => new DOMRect(0, 0, 500, 500);
    const engine = mount({ enabled: true, hint: false });

    expect(hintHost()).toBeNull();
    const event = pointerMove(fixture.main, 0, { clientY: 400 });
    expect(event.defaultPrevented).toBe(false);
    expect(engine.isOpen()).toBe(true); // left-edge reveal, not blocked content at x=0
    engine.destroy();
  });

  it("does not open on right panels", () => {
    appendFixture();
    const rightPanel = document.createElement("aside");
    rightPanel.setAttribute("role", "dialog");
    rightPanel.setAttribute("aria-hidden", "true");
    document.body.append(rightPanel);

    const engine = mount({ enabled: true });
    pointerMove(rightPanel, 600);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("ignores hover on touch-only devices without disabling hint click or keyboard focus", () => {
    const fixture = appendFixture();
    const originalMatchMedia = window.matchMedia?.bind(window) ?? null;
    window.matchMedia = (query: string): MediaQueryList => ({
      media: query,
      matches: false,
      onchange: null,
      addEventListener(): void {},
      removeEventListener(): void {},
      addListener(): void {},
      removeListener(): void {},
      dispatchEvent(): boolean {
        return true;
      },
    });

    try {
      const engine = mount({ enabled: true, hint: true });
      pointerMove(document, 0, { pointerType: "touch" });
      expect(engine.isOpen()).toBe(false);

      const host = hintHost();
      host?.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
      expect(engine.isOpen()).toBe(true);

      engine.destroy();
      const keyboardEngine = mount({ enabled: true, hint: false });
      focusIn(fixture.button);
      expect(keyboardEngine.isOpen()).toBe(true);
      keyboardEngine.destroy();
    } finally {
      if (originalMatchMedia) window.matchMedia = originalMatchMedia;
      else Reflect.deleteProperty(window, "matchMedia");
    }
  });
});

describe("pointer-inside union incl. portaled popups", () => {
  it("treats aside, wrapper, hint, sidebar popups, data-open dialogs, menus and listboxes as inside", () => {
    const fixture = appendFixture();
    const hint = document.createElement("div");
    document.body.append(hint);

    expect(isInsideTarget(fixture.aside, [fixture.aside, fixture.wrapper], [])).toBe(
      true,
    );
    expect(isInsideTarget(fixture.button, [fixture.aside], [])).toBe(true);
    expect(isInsideTarget(fixture.main, [fixture.aside], [])).toBe(false);

    const popup = openPopup();
    expect(isInsideTarget(popup, [fixture.aside, fixture.wrapper], getOpenPopups(document))).toBe(
      true,
    );

    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.setAttribute("data-open", "");
    document.body.append(menu);
    expect(getOpenPopups(document)).toContain(menu);

    const listbox = document.createElement("div");
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("data-state", "open");
    document.body.append(listbox);
    expect(getOpenPopups(document)).toContain(listbox);

    void hint;
  });

  it("keeps the rail open when pointer moves from sidebar into an external dialog/popper", () => {
    const fixture = appendFixture();
    const popup = openPopup();
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    pointerMove(fixture.main, 600);
    vi.advanceTimersByTime(100);
    pointerMove(popup, 300);
    vi.advanceTimersByTime(1000);

    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("keeps scheduling close when the portaled popup is closed or aria-hidden", () => {
    const fixture = appendFixture();
    const popup = openPopup();
    popup.setAttribute("aria-hidden", "true");
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    pointerMove(popup, 300);
    vi.advanceTimersByTime(250);

    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });
});

describe("keyboard focus", () => {
  it("opens on focusin inside sidebar and closes on focusout only when focus leaves inside-union after hideDelay", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    focusOut(fixture.button, fixture.main);
    vi.advanceTimersByTime(249);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(false);

    focusIn(fixture.button);
    focusOut(fixture.button, fixture.main);
    vi.advanceTimersByTime(100);
    focusIn(fixture.button); // a real re-entry would first fire focusin inside
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);

    engine.destroy();
  });

  it("does not schedule close when focus moves to a portaled popup, and closes when it leaves popup union", () => {
    const fixture = appendFixture();
    const popup = openPopup();
    const engine = mount({ enabled: true, hideDelay: 250 });

    focusIn(fixture.button);
    focusOut(fixture.button, popup);
    focusIn(popup);
    vi.advanceTimersByTime(500);
    expect(engine.isOpen()).toBe(true);

    focusOut(popup, fixture.main);
    vi.advanceTimersByTime(249);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(false);

    engine.destroy();
  });
});

describe("hint rendering + click", () => {
  it("renders a small shadow-DOM hint only when enabled + hint + sidebar, and hint click opens", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: true });

    const host = hintHost();
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).not.toBeNull();
    expect(host?.shadowRoot?.querySelector(".hint")).not.toBeNull();
    expect(host?.getAttribute("aria-hidden")).not.toBe("true");

    const click = new MouseEvent("click", { bubbles: true, cancelable: true, composed: true });
    host?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(engine.isOpen()).toBe(true);

    engine.setSettings(settings({ enabled: true, hint: false }));
    expect(hintHost()).toBeNull();

    engine.setSettings(settings({ enabled: true, hint: true }));
    expect(hintHost()).not.toBeNull();

    engine.setSettings(settings({ enabled: false, hint: true }));
    expect(hintHost()).toBeNull();

    void fixture;
  });

  it("does not render hint without sidebar", () => {
    const engine = mount({ enabled: true, hint: true });
    expect(hintHost()).toBeNull();
    engine.destroy();
  });
});

describe("SPA remounting", () => {
  it("re-tags replacement wrapper/shell/aside nodes without retaining stale tagging", async () => {
    vi.useRealTimers();
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: true });
    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);

    const oldWrapper = fixture.wrapper;
    const oldShell = fixture.shell;
    const oldWrapperAttr = oldWrapper.hasAttribute(RAIL_WRAPPER_ATTR);

    const newShell = document.createElement("div");
    newShell.style.display = "grid";
    const newWrapper = document.createElement("div");
    const newAside = document.createElement("aside");
    newAside.setAttribute("data-slot", "sidebar");
    const newButton = document.createElement("button");
    newAside.append(newButton);
    newWrapper.append(newAside);
    const newMain = document.createElement("main");
    newShell.append(newWrapper, newMain);

    oldShell.replaceWith(newShell);

    await vi.waitFor(() => {
      expect(newWrapper.getAttribute(RAIL_WRAPPER_ATTR)).toBe(RAIL_ON);
      expect(newShell.getAttribute(RAIL_SHELL_ATTR)).toBe(RAIL_ON);
    });

    expect(oldWrapperAttr).toBe(true);
    expect(oldWrapper.hasAttribute(RAIL_WRAPPER_ATTR)).toBe(false);
    expect(oldWrapper.hasAttribute(RAIL_OPEN_ATTR)).toBe(false);
    expect(oldShell.hasAttribute(RAIL_SHELL_ATTR)).toBe(false);
    expect(newWrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_ON);
    expect(hintHost()).not.toBeNull();

    newButton.dispatchEvent(focusInEvent());
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });
});

function focusInEvent(): FocusEvent {
  return new FocusEvent("focusin", { bubbles: true });
}

describe("disabled teardown + restore", () => {
  it("disabled removes listeners + hint + tags + timers, restores attrs/grid, and sets root off", () => {
    const fixture = appendFixture();
    const shellStyleBefore = fixture.shell.getAttribute("style") ?? "";
    const wrapperAttrsBefore = Array.from(fixture.wrapper.attributes).map((attr) => [
      attr.name,
      attr.value,
    ]);

    const engine = mount({ enabled: true, hint: true, hideDelay: 250 });
    pointerMove(fixture.aside, 20);
    pointerMove(fixture.main, 600); // schedule a pending close
    expect(engine.isOpen()).toBe(true);
    expect(hintHost()).not.toBeNull();
    expect(fixture.shell.hasAttribute(RAIL_SHELL_ATTR)).toBe(true);

    engine.setSettings(settings({ enabled: false, hint: true, hideDelay: 250 }));

    expect(engine.isOpen()).toBe(false);
    expect(document.documentElement.getAttribute(RAIL_ROOT_ATTR)).toBe(RAIL_OFF);
    expect(document.documentElement.getAttribute(RAIL_HINT_ATTR)).toBe(RAIL_ON);
    expect(fixture.wrapper.hasAttribute(RAIL_WRAPPER_ATTR)).toBe(false);
    expect(fixture.wrapper.hasAttribute(RAIL_OPEN_ATTR)).toBe(false);
    expect(fixture.shell.hasAttribute(RAIL_SHELL_ATTR)).toBe(false);
    expect(hintHost()).toBeNull();
    expect(fixture.shell.getAttribute("style") ?? "").toBe(shellStyleBefore);

    const attrsAfterDisable = Array.from(fixture.wrapper.attributes).map((attr) => [
      attr.name,
      attr.value,
    ]);
    expect(attrsAfterDisable).toEqual(wrapperAttrsBefore);

    vi.advanceTimersByTime(5000);
    pointerMove(document, 0);
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(false);
    expect(hintHost()).toBeNull();

    // No listener side effects while disabled.
    expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBeNull();
  });

  it("setting hint=false removes only hint; disabled applies off without touching FACEIT children", () => {
    const fixture = appendFixture();
    const asideBefore = fixture.aside.outerHTML;
    const engine = mount({ enabled: true, hint: true });

    engine.setSettings(settings({ enabled: true, hint: false }));
    expect(hintHost()).toBeNull();
    expect(fixture.aside.outerHTML).toBe(asideBefore);
    expect(fixture.aside.isConnected).toBe(true);

    engine.setSettings(settings({ enabled: false }));
    expect(fixture.aside.outerHTML).toBe(asideBefore);
  });

  it("restores original extension attr + CSS var values on destroy", () => {
    const fixture = appendFixture();
    document.documentElement.setAttribute(RAIL_ROOT_ATTR, "previous");
    document.documentElement.setAttribute(RAIL_HINT_ATTR, "previous");
    document.documentElement.style.setProperty(RAIL_WIDTH_VAR, "199px");
    fixture.wrapper.setAttribute(RAIL_WRAPPER_ATTR, "original");
    fixture.shell.setAttribute(RAIL_SHELL_ATTR, "original");

    const engine = createRailEngine(document);
    engine.setSettings(settings({ enabled: true }));
    engine.destroy();

    expect(document.documentElement.getAttribute(RAIL_ROOT_ATTR)).toBe("previous");
    expect(document.documentElement.getAttribute(RAIL_HINT_ATTR)).toBe("previous");
    expect(document.documentElement.style.getPropertyValue(RAIL_WIDTH_VAR)).toBe("199px");
    expect(fixture.wrapper.getAttribute(RAIL_WRAPPER_ATTR)).toBe("original");
    expect(fixture.shell.getAttribute(RAIL_SHELL_ATTR)).toBe("original");
  });
});

describe("prefers-reduced-motion", () => {
  it("plumbs reduced-motion changes through matchMedia without disabling hideDelay", () => {
    const reducedListeners = new Set<EventListener>();
    const canHoverListeners = new Set<EventListener>();
    let reducedMatches = true;

    function list(query: string, matches: boolean, listeners: Set<EventListener>): MediaQueryList {
      return {
        media: query,
        get matches(): boolean {
          return query === REDUCED_MOTION_QUERY ? reducedMatches : matches;
        },
        onchange: null,
        addEventListener(_type: string, listener: EventListenerOrEventListenerObject): void {
          if (typeof listener === "function") listeners.add(listener);
        },
        removeEventListener(_type: string, listener: EventListenerOrEventListenerObject): void {
          if (typeof listener === "function") listeners.delete(listener);
        },
        addListener(listener: (this: MediaQueryList, ev: MediaQueryListEvent) => void): void {
          listeners.add(listener as EventListener);
        },
        removeListener(listener: (this: MediaQueryList, ev: MediaQueryListEvent) => void): void {
          listeners.delete(listener as EventListener);
        },
        dispatchEvent(): boolean {
          return true;
        },
      };
    }

    const originalMatchMedia = window.matchMedia?.bind(window) ?? null;
    window.matchMedia = (query: string): MediaQueryList => {
      if (query === REDUCED_MOTION_QUERY) return list(query, reducedMatches, reducedListeners);
      if (query === CAN_HOVER_QUERY) return list(query, true, canHoverListeners);
      return list(query, false, new Set());
    };

    try {
      appendFixture();
      const engine = mount({ enabled: true, hideDelay: 250 });
      expect(engine.isReducedMotion()).toBe(true);

      reducedMatches = false;
      const event = new Event("change") as MediaQueryListEvent;
      Object.defineProperty(event, "matches", { value: false });
      for (const listener of reducedListeners) listener(event);
      expect(engine.isReducedMotion()).toBe(false);

      // CSS removes animation under reduced motion; timing contract is unchanged.
      expect(clampHideDelay(250)).toBe(250);
      engine.destroy();
    } finally {
      if (originalMatchMedia) window.matchMedia = originalMatchMedia;
      else Reflect.deleteProperty(window, "matchMedia");
    }
  });
});

describe("touch close paths (hint toggle + tap outside)", () => {
  it("touch: hint click opens, second click closes, tap outside closes, tap inside keeps open", () => {
    const restore = mockCanHover(false);
    try {
      const fixture = appendFixture();
      const engine = mount({ enabled: true, hint: true, hideDelay: 250 });
      const host = hintHost();
      expect(host).not.toBeNull();

      clickHint(host);
      expect(engine.isOpen()).toBe(true);

      clickHint(host);
      expect(engine.isOpen()).toBe(false);

      clickHint(host);
      expect(engine.isOpen()).toBe(true);

      pointerDown(fixture.aside, 20, { pointerType: "touch" });
      expect(engine.isOpen()).toBe(true);

      pointerDown(fixture.main, 600, { pointerType: "touch" });
      expect(engine.isOpen()).toBe(false);

      engine.destroy();
    } finally {
      restore();
    }
  });

  it("mouse: hint-opened rail still closes on pointer leaving after hideDelay", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: true, hideDelay: 250 });

    clickHint(hintHost());
    expect(engine.isOpen()).toBe(true);

    pointerMove(fixture.main, 600);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(250);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("mouse: pointerdown outside a hover-opened (non-manual) rail does not slam it shut early", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: false, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);

    pointerDown(fixture.main, 600);
    // mouse leave path owns timing; pointerdown alone must not close early
    expect(engine.isOpen()).toBe(true);
    pointerMove(fixture.main, 600);
    vi.advanceTimersByTime(250);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });
});

describe("window exit closes the rail", () => {
  it("pointerleave on documentElement schedules close after hideDelay", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);

    document.documentElement.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(249);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("pointerleave on document schedules close; re-entry cancels it", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    document.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(100);
    pointerMove(fixture.aside, 20);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("window blur schedules close; re-entry cancels it", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);

    window.dispatchEvent(new Event("blur"));
    vi.advanceTimersByTime(100);
    pointerMove(fixture.aside, 20);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);

    window.dispatchEvent(new Event("blur"));
    vi.advanceTimersByTime(250);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });
});

describe("Escape closes the rail only from inside, never over a FACEIT dialog", () => {
  it("Escape with focus inside the sidebar closes and blurs focus out of the hidden rail", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true });

    fixture.button.focus();
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    const event = keyDown(fixture.button, "Escape");
    expect(event.defaultPrevented).toBe(false);
    expect(engine.isOpen()).toBe(false);
    expect(document.activeElement).toBe(document.body);
    engine.destroy();
  });

  it("Escape does nothing while a portaled dialog is open; closes once the dialog is gone", () => {
    const fixture = appendFixture();
    const popup = openPopup();
    const engine = mount({ enabled: true });

    fixture.button.focus();
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    keyDown(fixture.button, "Escape");
    expect(engine.isOpen()).toBe(true);

    popup.remove();
    keyDown(fixture.button, "Escape");
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("Escape with focus outside the rail leaves a hover-opened rail alone", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true });

    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);

    fixture.main.focus();
    keyDown(fixture.main, "Escape");
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });
});

describe("hint is a real button", () => {
  it("renders a focusable button with a localized aria-label and aria-expanded tracking open state", () => {
    appendFixture();
    const engine = mount({ enabled: true, hint: true });
    const host = hintHost();
    const button = host?.shadowRoot?.querySelector("button.hint");

    expect(button).not.toBeNull();
    expect(button?.getAttribute("type")).toBe("button");
    expect(button?.getAttribute("aria-label")).toBe("Open FACEIT sidebar");
    expect((button as HTMLButtonElement | null)?.tabIndex).toBe(0);
    expect(button?.getAttribute("aria-expanded")).toBe("false");

    button?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true }),
    );
    expect(engine.isOpen()).toBe(true);
    expect(button?.getAttribute("aria-expanded")).toBe("true");

    button?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true }),
    );
    expect(engine.isOpen()).toBe(false);
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    engine.destroy();
  });

  it("hint aria-label follows the site language (ru lang attr wins)", () => {
    appendFixture();
    document.documentElement.lang = "ru";
    try {
      const engine = mount({ enabled: true, hint: true });
      const button = hintHost()?.shadowRoot?.querySelector("button.hint");
      expect(button?.getAttribute("aria-label")).toBe(
        "Открыть боковую панель FACEIT",
      );
      engine.destroy();
    } finally {
      document.documentElement.lang = "";
    }
  });
});

describe("cheap paths (perf counts)", () => {
  it("unrelated mutation batch does not re-measure width or walk computed styles", async () => {
    vi.useRealTimers();
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: true });

    const computed = vi.spyOn(window, "getComputedStyle");
    const rect = vi.spyOn(fixture.aside, "getBoundingClientRect");
    computed.mockClear();
    rect.mockClear();

    const stray = document.createElement("div");
    stray.textContent = "unrelated";
    fixture.main.append(stray);
    // MutationObserver callbacks are microtasks; a macrotask flush proves
    // the batch ran before we read the counts
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(computed.mock.calls.length).toBe(0);
    expect(rect.mock.calls.length).toBe(0);
    expect(fixture.wrapper.getAttribute(RAIL_WRAPPER_ATTR)).toBe(RAIL_ON);
    expect(fixture.shell.getAttribute(RAIL_SHELL_ATTR)).toBe(RAIL_ON);
    engine.destroy();
  });

  it("closed pointermove away from the edge skips the open-popup scan entirely", () => {
    const fixture = appendFixture();
    openPopup();
    const engine = mount({ enabled: true });

    const computed = vi.spyOn(window, "getComputedStyle");
    const rect = vi.spyOn(fixture.aside, "getBoundingClientRect");
    computed.mockClear();
    rect.mockClear();

    pointerMove(fixture.main, 600);
    expect(engine.isOpen()).toBe(false);
    expect(computed.mock.calls.length).toBe(0);
    expect(rect.mock.calls.length).toBe(0);
    engine.destroy();
  });

  it("no-sidebar page: pointermove away from the edge does no computed-style work", () => {
    const other = document.createElement("main");
    document.body.append(other);
    const engine = mount({ enabled: true, hint: true });

    const computed = vi.spyOn(window, "getComputedStyle");
    computed.mockClear();

    pointerMove(other, 600);
    expect(engine.isOpen()).toBe(false);
    expect(computed.mock.calls.length).toBe(0);
    engine.destroy();
  });
});

describe("popupIsOpen honesty (m8)", () => {
  it("excludes opacity:0 and pointer-events:none candidates, keeps a normal dialog", () => {
    const normal = openPopup();

    const invisible = openPopup();
    invisible.style.opacity = "0";

    const noPointer = openPopup();
    noPointer.style.pointerEvents = "none";

    const popups = getOpenPopups(document);
    expect(popups).toContain(normal);
    expect(popups).not.toContain(invisible);
    expect(popups).not.toContain(noPointer);
  });
});

function friendsTray(main: HTMLElement): HTMLElement {
  // live shape measured 2026-12-13: portaled role=dialog tray inside main,
  // data-open + data-dialog-type="TRAY", NOT inside the sidebar wrapper
  const tray = document.createElement("div");
  tray.setAttribute("role", "dialog");
  tray.setAttribute("data-open", "");
  tray.setAttribute("data-dialog-type", "TRAY");
  const inner = document.createElement("button");
  inner.type = "button";
  inner.textContent = "A friend";
  tray.append(inner);
  main.append(tray);
  return tray;
}

describe("friends tray + pointer/focus interplay", () => {
  it("pointer away closes the rail while focus sits in the open tray", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });
    const tray = friendsTray(fixture.main);
    const trayButton = tray.querySelector("button") as HTMLButtonElement;

    focusIn(fixture.button);
    focusIn(trayButton);
    expect(engine.isOpen()).toBe(true);

    pointerMove(fixture.main, 900);
    vi.advanceTimersByTime(250);
    expect(engine.isOpen()).toBe(false);
    expect(tray.isConnected).toBe(true);
    engine.destroy();
  });

  it("pointer over the tray keeps the rail open (popup union unchanged)", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });
    const tray = friendsTray(fixture.main);

    pointerMove(fixture.aside, 20);
    expect(engine.isOpen()).toBe(true);
    pointerMove(tray, 300);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("pointer away closes the rail while focus is on the sidebar trigger and the tray is open", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });
    friendsTray(fixture.main);

    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    pointerMove(fixture.main, 900);
    vi.advanceTimersByTime(250);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("without the tray, sidebar focus still keeps a pointer-away rail open (keyboard path)", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    pointerMove(fixture.main, 900);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("Escape does not close the rail under the open tray; FACEIT owns it", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true });
    friendsTray(fixture.main);

    fixture.button.focus();
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    keyDown(fixture.button, "Escape");
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });
});

describe("SPA route change clears stale inside state", () => {
  it("popstate clears sidebar focus state so the rail closes after hideDelay", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    try {
      window.history.pushState({}, "", "/ru/home");
      window.dispatchEvent(new Event("popstate"));
      vi.advanceTimersByTime(250);
      expect(engine.isOpen()).toBe(false);
    } finally {
      window.history.pushState({}, "", "/");
    }
    engine.destroy();
  });

  it("pushState navigation is picked up on the next pointermove away from the rail", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250 });

    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);

    try {
      window.history.pushState({}, "", "/ru/players/someone");
      pointerMove(fixture.main, 900);
      vi.advanceTimersByTime(250);
      expect(engine.isOpen()).toBe(false);
    } finally {
      window.history.pushState({}, "", "/");
    }
    engine.destroy();
  });
});

describe("sidebar side setting (left/right)", () => {
  const rightEdgeX = () => window.innerWidth - 4;

  it("applies the side attribute on <html> and restores it on destroy", () => {
    appendFixture();
    const engine = mount({ enabled: true, side: "right" });
    expect(document.documentElement.getAttribute(RAIL_SIDE_ATTR)).toBe("right");
    engine.destroy();
    expect(document.documentElement.getAttribute(RAIL_SIDE_ATTR)).toBeNull();

    appendFixture();
    const leftEngine = mount({ enabled: true, side: "left" });
    expect(document.documentElement.getAttribute(RAIL_SIDE_ATTR)).toBe("left");
    leftEngine.destroy();
    expect(document.documentElement.getAttribute(RAIL_SIDE_ATTR)).toBeNull();
  });

  it("right side: right edge opens, left edge does not, pointer away closes", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250, side: "right" });

    pointerMove(fixture.main, 2);
    expect(engine.isOpen()).toBe(false);

    pointerMove(document, rightEdgeX());
    expect(engine.isOpen()).toBe(true);
    expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_ON);

    pointerMove(fixture.main, 600);
    vi.advanceTimersByTime(249);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("right side: hint pill is anchored to the right edge", () => {
    appendFixture();
    const engine = mount({ enabled: true, hint: true, side: "right" });
    const style = hintHost()?.shadowRoot?.querySelector("style")?.textContent ?? "";
    expect(style).toContain("right: 0");
    engine.destroy();
  });

  it("flipping side while open repositions closed, never stuck half-open", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hideDelay: 250, side: "left" });

    pointerMove(document, 2);
    expect(engine.isOpen()).toBe(true);

    engine.setSettings(settings({ enabled: true, hideDelay: 250, side: "right" }));
    expect(document.documentElement.getAttribute(RAIL_SIDE_ATTR)).toBe("right");
    expect(engine.isOpen()).toBe(false);
    expect(fixture.wrapper.getAttribute(RAIL_OPEN_ATTR)).toBe(RAIL_OFF);

    // the new right edge works immediately after the flip
    pointerMove(document, rightEdgeX());
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("right side: tap-outside closes a hint-opened rail, Escape closes from inside", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, hint: true, side: "right" });

    clickHint(hintHost());
    expect(engine.isOpen()).toBe(true);
    pointerDown(fixture.main, 600, { pointerType: "touch" });
    expect(engine.isOpen()).toBe(false);

    fixture.button.focus();
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);
    keyDown(fixture.button, "Escape");
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });
});

describe("openDelay dwell", () => {
  it("clamps openDelay to integer milliseconds in 0..1000", () => {
    expect(clampOpenDelay(-1)).toBe(0);
    expect(clampOpenDelay(0)).toBe(0);
    expect(clampOpenDelay(300)).toBe(300);
    expect(clampOpenDelay(1000)).toBe(1000);
    expect(clampOpenDelay(1001)).toBe(1000);
    expect(clampOpenDelay(Number.NaN)).toBe(0);
  });

  it("openDelay=0 keeps the old synchronous edge open", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 0 });
    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("edge hover waits the full dwell: closed at 299ms, open at 300ms", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);
    vi.advanceTimersByTime(299);
    expect(engine.isOpen()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("leaving the edge before the deadline cancels the pending open for good", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });

    pointerMove(document, 0);
    vi.advanceTimersByTime(100);
    pointerMove(fixture.main, 600);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("moves inside the edge zone do not restart the dwell", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });

    pointerMove(document, 0);
    vi.advanceTimersByTime(200);
    pointerMove(document, 4);
    pointerMove(fixture.main, 2);
    // 299ms after the first entry, not after the latest move inside
    vi.advanceTimersByTime(99);
    expect(engine.isOpen()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("focusin into the sidebar bypasses a pending dwell instantly", () => {
    const fixture = appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);
    focusIn(fixture.button);
    expect(engine.isOpen()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("hint click bypasses a pending dwell instantly", () => {
    appendFixture();
    const engine = mount({ enabled: true, hint: true, openDelay: 300 });

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);
    clickHint(hintHost());
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("disable during a pending dwell cancels it and leaks no timer", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });
    const timersBeforeDwell = vi.getTimerCount();

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);
    expect(vi.getTimerCount()).toBe(timersBeforeDwell + 1);

    engine.setSettings(settings({ enabled: false, openDelay: 300 }));
    expect(vi.getTimerCount()).toBe(timersBeforeDwell);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("destroy during a pending dwell cancels it; later advancement never opens", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });
    const timersBeforeDwell = vi.getTimerCount();

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);
    expect(vi.getTimerCount()).toBe(timersBeforeDwell + 1);

    engine.destroy();
    expect(vi.getTimerCount()).toBe(timersBeforeDwell);
    vi.advanceTimersByTime(5000);
    expect(engine.isOpen()).toBe(false);
  });

  it("side flip during a pending dwell cancels it", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300, side: "left" });

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);

    engine.setSettings(settings({ enabled: true, openDelay: 300, side: "right" }));
    // no getTimerCount here: the flip mutates root attrs, which queues
    // MutationObserver callbacks the fake clock also counts - the
    // behavioural proof below is what matters (never opens)
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(false);
    engine.destroy();
  });

  it("route change during a pending dwell cancels it", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300 });
    const timersBeforeDwell = vi.getTimerCount();

    pointerMove(document, 0);
    expect(engine.isOpen()).toBe(false);

    try {
      window.history.pushState({}, "", "/ru/open-delay-route");
      window.dispatchEvent(new Event("popstate"));
      expect(vi.getTimerCount()).toBe(timersBeforeDwell);
      vi.advanceTimersByTime(1000);
      expect(engine.isOpen()).toBe(false);
    } finally {
      window.history.pushState({}, "", "/");
    }
    engine.destroy();
  });

  it("right side mirrors the dwell on the right edge only", () => {
    appendFixture();
    const engine = mount({ enabled: true, openDelay: 300, side: "right" });

    pointerMove(document, 0);
    vi.advanceTimersByTime(1000);
    expect(engine.isOpen()).toBe(false);

    pointerMove(document, window.innerWidth - 4);
    expect(engine.isOpen()).toBe(false);
    vi.advanceTimersByTime(299);
    expect(engine.isOpen()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(engine.isOpen()).toBe(true);
    engine.destroy();
  });

  it("coarse-pointer hint style widens the target to 44px while fine styles stay put", () => {
    appendFixture();
    const engine = mount({ enabled: true, hint: true });
    const style =
      hintHost()?.shadowRoot?.querySelector("style")?.textContent ?? "";

    // fine-pointer baseline is untouched
    expect(style).toContain("z-index: 989");
    expect(style).toContain("width: 8px");
    expect(style).toContain("height: 56px");
    expect(style).toContain("left: 0");
    expect(style).toContain("@media (prefers-reduced-motion: reduce)");

    const coarseIndex = style.indexOf("@media (pointer: coarse)");
    expect(coarseIndex).toBeGreaterThan(-1);
    const coarse = style.slice(coarseIndex);
    expect(coarse).toContain("44px");
    expect(coarse).toContain("min-width: 44px");
    expect(coarse).toContain("background: transparent");
    expect(coarse).toContain(".hint::after");
    expect(coarse).toContain("width: 4px");
    expect(coarse).toContain("height: 48px");
    engine.destroy();
  });
});
