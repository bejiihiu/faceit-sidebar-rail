import {
  RAIL_HINT_ATTR,
  RAIL_OFF,
  RAIL_ON,
  RAIL_ROOT_ATTR,
  RAIL_WIDTH_PX,
  RAIL_WIDTH_VAR,
} from "../shared/rail";
import { clampInt } from "../shared/clamp";
import { HIDE_DELAY_RANGE, type Settings } from "../shared/settings";

/** Extension-owned attributes. Shipped FACEIT attributes are never rewritten. */
export const RAIL_WRAPPER_ATTR = "data-faceit-rail-wrapper";
export const RAIL_SHELL_ATTR = "data-faceit-rail-shell";
export const RAIL_OPEN_ATTR = "data-faceit-rail-open";
export const RAIL_HINT_HOST_ATTR = "data-faceit-rail-hint-host";

export const EDGE_TRIGGER_PX = 8;

const SIDEBAR_SELECTOR = 'aside[data-slot="sidebar"]';
const OPEN_POPUP_SELECTOR = [
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tooltip"]',
  '[data-open]',
  '[data-popup-open]',
  '[data-state="open"]',
  "[data-radix-popper-content-wrapper]",
].join(", ");

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const CAN_HOVER_QUERY = "(hover: hover) and (pointer: fine)";

const HINT_STYLE = `
:host {
  position: fixed;
  top: 50%;
  left: 0;
  z-index: 989;
  display: block;
  width: 12px;
  height: 72px;
  transform: translateY(-50%);
  pointer-events: auto;
}
.hint {
  display: block;
  width: 4px;
  height: 48px;
  margin: 12px auto;
  border-radius: 999px;
  background: var(--rail-accent, #ff5b00);
  box-shadow: 0 0 0 1px var(--rail-accent-wash, rgba(255, 91, 0, 0.14));
}
@media (prefers-reduced-motion: reduce) {
  :host { transition: none; }
}`;

export type RailParts = {
  sidebar: HTMLElement;
  wrapper: HTMLElement;
  shell: HTMLElement;
};

export type RailEngine = {
  setSettings(settings: Settings): void;
  refresh(): void;
  destroy(): void;
  isOpen(): boolean;
  isReducedMotion(): boolean;
};

type OriginalAttr = string | null;

const originalAttrs = new WeakMap<Element, Map<string, OriginalAttr>>();

function rememberAttr(el: Element, name: string): void {
  let attrs = originalAttrs.get(el);
  if (!attrs) {
    attrs = new Map();
    originalAttrs.set(el, attrs);
  }
  if (!attrs.has(name)) attrs.set(name, el.getAttribute(name));
}

function setOwnedAttr(el: Element, name: string, value: string): void {
  rememberAttr(el, name);
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function restoreOwnedAttr(el: Element, name: string): void {
  const attrs = originalAttrs.get(el);
  if (!attrs?.has(name)) {
    el.removeAttribute(name);
    return;
  }

  const original = attrs.get(name) ?? null;
  if (original === null) el.removeAttribute(name);
  else el.setAttribute(name, original);

  attrs.delete(name);
  if (attrs.size === 0) originalAttrs.delete(el);
}

// thin wrapper over the shared clamp so existing callers/tests keep working;
// non-finite input falls back to the minimum here (settings use the default)
export function clampHideDelay(value: number): number {
  return clampInt(value, HIDE_DELAY_RANGE, HIDE_DELAY_RANGE.min);
}

function asHtmlElement(value: Element | null): HTMLElement | null {
  return value instanceof HTMLElement ? value : null;
}

function shellHasMain(shell: HTMLElement, wrapper: HTMLElement): boolean {
  for (const main of shell.querySelectorAll("main")) {
    if (!wrapper.contains(main)) return true;
  }
  return false;
}

function displayMode(el: HTMLElement, win: Window | null): string {
  if (!win) return el.style.display;
  try {
    return win.getComputedStyle(el).display;
  } catch {
    return el.style.display;
  }
}

function isGridOrFlex(el: HTMLElement, win: Window | null): boolean {
  const display = displayMode(el, win);
  return (
    display === "grid" ||
    display === "inline-grid" ||
    display === "flex" ||
    display === "inline-flex"
  );
}

export function findRailParts(
  root: Document | HTMLElement = document,
): RailParts | null {
  const sidebar = root.querySelector<HTMLElement>(SIDEBAR_SELECTOR);
  if (!sidebar) return null;

  const wrapper = asHtmlElement(sidebar.parentElement);
  if (!wrapper) return null;

  const doc: Document =
    root.nodeType === 9
      ? (root as Document)
      : (root as HTMLElement).ownerDocument;
  const win = doc.defaultView;

  let ancestor = wrapper.parentElement;
  while (ancestor && ancestor !== doc.body && ancestor !== doc.documentElement) {
    const shell = asHtmlElement(ancestor);
    if (
      shell &&
      shellHasMain(shell, wrapper) &&
      isGridOrFlex(shell, win)
    ) {
      return { sidebar, wrapper, shell };
    }
    ancestor = ancestor.parentElement;
  }

  return null;
}

function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}

function targetInside(target: Node, roots: readonly Element[]): boolean {
  return roots.some((root) => root === target || root.contains(target));
}

export function isInsideTarget(
  target: EventTarget | null,
  insideRoots: readonly Element[],
  popups: readonly Element[] = [],
): boolean {
  if (!isNode(target)) return false;

  let current: Node | null = target;
  while (current) {
    if (targetInside(current, insideRoots) || targetInside(current, popups)) {
      return true;
    }

    const rootNode: Node = current.getRootNode();
    let shadowHost: Element | null = null;
    if (rootNode.nodeType === 11 && "host" in rootNode) {
      shadowHost = (rootNode as ShadowRoot).host;
    }
    current = shadowHost;
  }

  return false;
}

function eventInside(
  event: Event,
  insideRoots: readonly Element[],
  popups: readonly Element[],
): boolean {
  if (typeof event.composedPath === "function") {
    const path = event.composedPath();
    if (path.length > 0) {
      return path.some((target) => isInsideTarget(target, insideRoots, popups));
    }
  }
  return isInsideTarget(event.target, insideRoots, popups);
}

function popupIsOpen(el: HTMLElement): boolean {
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.hidden) return false;
  if (el.getAttribute("data-state") === "closed") return false;
  if (el.getAttribute("data-open") === "false") return false;
  if (el.hasAttribute("data-closed")) return false;
  if (el.hasAttribute("data-ending-style")) return false;

  const win = el.ownerDocument.defaultView;
  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }

  return true;
}

export function getOpenPopups(
  root: Document | HTMLElement = document,
): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(OPEN_POPUP_SELECTOR)).filter(
    popupIsOpen,
  );
}

function matchMediaSafe(win: Window, query: string): MediaQueryList | null {
  if (typeof win.matchMedia !== "function") return null;
  try {
    return win.matchMedia(query);
  } catch {
    return null;
  }
}

export function createRailEngine(
  rootDocument: Document,
  win: Window | null = rootDocument.defaultView,
): RailEngine {
  let settings: Settings = {
    version: 1,
    enabled: false,
    hint: false,
    hideDelay: 250,
  };
  let currentSidebar: HTMLElement | null = null;
  let currentWrapper: HTMLElement | null = null;
  let currentShell: HTMLElement | null = null;
  let hintHost: HTMLElement | null = null;
  let hintClickAttached = false;
  let open = false;
  let pointerInside = false;
  let focusInside = false;
  let lastPointerTarget: EventTarget | null = null;
  let closeTimer: number | null = null;
  let listenersAttached = false;
  let observer: MutationObserver | null = null;
  let observerObserving = false;
  // root state owed to a missing <html>: setSettings can land before the
  // root exists (document_start), and the disabled path attaches no main
  // listeners, so a dedicated one-shot retry applies it once the root
  // appears instead of relying on the enabled-only DOMContentLoaded path
  let rootStatePending = false;
  let rootRetryAttached = false;
  let reducedMotionMedia: MediaQueryList | null = null;
  let canHoverMedia: MediaQueryList | null = null;
  let reducedMotion = false;
  let canHover = true;
  let destroyed = false;

  const root = rootDocument.documentElement;
  const originalRootAttrs = new Map<string, OriginalAttr>([
    [RAIL_ROOT_ATTR, root?.getAttribute(RAIL_ROOT_ATTR) ?? null],
    [RAIL_HINT_ATTR, root?.getAttribute(RAIL_HINT_ATTR) ?? null],
  ]);
  const originalWidthValue = root?.style.getPropertyValue(RAIL_WIDTH_VAR) ?? "";
  const originalWidthPriority =
    root?.style.getPropertyPriority(RAIL_WIDTH_VAR) ?? "";

  function insideRoots(): Element[] {
    return [currentSidebar, currentWrapper, hintHost].filter(
      (el): el is HTMLElement => el !== null,
    );
  }

  function currentPopups(): HTMLElement[] {
    return getOpenPopups(rootDocument);
  }

  function isInsideAny(target: EventTarget | null): boolean {
    return isInsideTarget(target, insideRoots(), currentPopups());
  }

  function eventInsideUnion(event: Event): boolean {
    return eventInside(event, insideRoots(), currentPopups());
  }

  function eventInsideSidebar(event: Event): boolean {
    const roots = [currentSidebar, currentWrapper].filter(
      (el): el is HTMLElement => el !== null,
    );
    return eventInside(event, roots, []);
  }

  function cancelClose(): void {
    if (closeTimer !== null) {
      win?.clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function renderOpen(): void {
    if (!currentWrapper) return;
    setOwnedAttr(currentWrapper, RAIL_OPEN_ATTR, open ? RAIL_ON : RAIL_OFF);
  }

  function openRail(): void {
    if (!settings.enabled || destroyed) return;
    // don't rediscover + remeasure on every pointermove - the mutation
    // observer owns remount detection, this is just a cheap stale check
    if (
      !currentSidebar ||
      !currentSidebar.isConnected ||
      !currentWrapper?.isConnected
    ) {
      syncParts();
    }
    if (!currentWrapper || !currentSidebar) return;

    cancelClose();
    open = true;
    renderOpen();
  }

  function closeRail(): void {
    cancelClose();
    open = false;
    renderOpen();
  }

  function isInsideCurrent(): boolean {
    if (pointerInside || focusInside) return true;
    if (isInsideAny(rootDocument.activeElement)) return true;
    return lastPointerTarget ? isInsideAny(lastPointerTarget) : false;
  }

  function scheduleClose(): void {
    if (!settings.enabled || !open || destroyed) return;
    cancelClose();

    if (isInsideCurrent()) return;

    const hideDelay = clampHideDelay(settings.hideDelay);
    if (hideDelay === 0) {
      if (!isInsideCurrent()) closeRail();
      return;
    }

    if (!win) return;
    closeTimer = win.setTimeout(() => {
      closeTimer = null;
      if (!isInsideCurrent()) closeRail();
    }, hideDelay);
  }

  function detachRootRetry(): void {
    if (!rootRetryAttached) return;
    rootDocument.removeEventListener("DOMContentLoaded", onRootAvailable);
    rootRetryAttached = false;
  }

  function onRootAvailable(): void {
    detachRootRetry();
    applyRootState();
    ensureObserver();
    syncParts();
  }

  function applyRootState(): void {
    const html = rootDocument.documentElement;
    if (!html) {
      rootStatePending = true;
      if (!rootRetryAttached && !destroyed) {
        rootDocument.addEventListener("DOMContentLoaded", onRootAvailable);
        rootRetryAttached = true;
      }
      return;
    }

    rootStatePending = false;
    detachRootRetry();
    html.setAttribute(RAIL_ROOT_ATTR, settings.enabled ? RAIL_ON : RAIL_OFF);
    html.setAttribute(RAIL_HINT_ATTR, settings.hint ? RAIL_ON : RAIL_OFF);
    if (!html.style.getPropertyValue(RAIL_WIDTH_VAR)) {
      html.style.setProperty(RAIL_WIDTH_VAR, `${RAIL_WIDTH_PX}px`);
    }
  }

  function measureSidebar(sidebar: HTMLElement): void {
    const html = rootDocument.documentElement;
    if (!html) return;

    let width = 0;
    try {
      width = sidebar.getBoundingClientRect().width;
    } catch {
      width = 0;
    }

    if (Number.isFinite(width) && width > 0) {
      html.style.setProperty(RAIL_WIDTH_VAR, `${width}px`);
    }
  }

  function untagWrapper(wrapper: HTMLElement): void {
    restoreOwnedAttr(wrapper, RAIL_OPEN_ATTR);
    restoreOwnedAttr(wrapper, RAIL_WRAPPER_ATTR);
  }

  function untagShell(shell: HTMLElement): void {
    restoreOwnedAttr(shell, RAIL_SHELL_ATTR);
  }

  function untagCurrent(): void {
    const wrapper = currentWrapper;
    const shell = currentShell;
    currentSidebar = null;
    currentWrapper = null;
    currentShell = null;

    if (wrapper) untagWrapper(wrapper);
    if (shell) untagShell(shell);
  }

  function renderHint(): void {
    const wantsHint = settings.enabled && settings.hint && currentSidebar !== null;
    if (!wantsHint) {
      removeHint();
      return;
    }

    if (hintHost?.isConnected) {
      // at document_start body may not exist yet and we append to <html>;
      // move into body as soon as there is one
      if (rootDocument.body && hintHost.parentElement !== rootDocument.body) {
        rootDocument.body.append(hintHost);
      }
      return;
    }
    if (hintHost) removeHint();

    hintHost = rootDocument.createElement("div");
    hintHost.setAttribute(RAIL_HINT_HOST_ATTR, RAIL_ON);
    const shadow = hintHost.attachShadow({ mode: "open" });

    const style = rootDocument.createElement("style");
    style.textContent = HINT_STYLE;
    const hint = rootDocument.createElement("div");
    hint.className = "hint";
    hint.setAttribute("aria-hidden", "true");
    shadow.append(style, hint);

    hintHost.addEventListener("click", onHintClick);
    hintClickAttached = true;
    (rootDocument.body ?? rootDocument.documentElement)?.append(hintHost);
  }

  function removeHint(): void {
    if (hintHost && hintClickAttached) hintHost.removeEventListener("click", onHintClick);
    hintHost?.remove();
    hintHost = null;
    hintClickAttached = false;
  }

  function onHintClick(): void {
    openRail();
  }

  function syncParts(): RailParts | null {
    if (!settings.enabled || destroyed) return null;

    const parts = findRailParts(rootDocument);
    if (!parts) {
      const previousWrapper = currentWrapper;
      const previousShell = currentShell;
      currentSidebar = null;
      currentWrapper = null;
      currentShell = null;
      if (previousWrapper) untagWrapper(previousWrapper);
      if (previousShell) untagShell(previousShell);
      removeHint();
      return null;
    }

    if (currentWrapper && currentWrapper !== parts.wrapper) untagWrapper(currentWrapper);
    if (currentShell && currentShell !== parts.shell) untagShell(currentShell);

    currentSidebar = parts.sidebar;
    currentWrapper = parts.wrapper;
    currentShell = parts.shell;

    setOwnedAttr(currentWrapper, RAIL_WRAPPER_ATTR, RAIL_ON);
    setOwnedAttr(currentWrapper, RAIL_OPEN_ATTR, open ? RAIL_ON : RAIL_OFF);
    setOwnedAttr(currentShell, RAIL_SHELL_ATTR, RAIL_ON);
    measureSidebar(currentSidebar);
    renderHint();

    return parts;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!settings.enabled || destroyed || !canHover) return;

    const atLeftEdge = Number.isFinite(event.clientX) && event.clientX <= EDGE_TRIGGER_PX;
    lastPointerTarget = event.target;
    pointerInside = atLeftEdge || eventInsideUnion(event);

    if (pointerInside) openRail();
    else if (open) scheduleClose();
  }

  function onFocusIn(event: FocusEvent): void {
    if (!settings.enabled || destroyed) return;

    syncParts();
    focusInside = eventInsideUnion(event);
    if (eventInsideSidebar(event)) openRail();
    else if (focusInside) cancelClose();
  }

  function onFocusOut(event: FocusEvent): void {
    if (!settings.enabled || destroyed) return;

    const relatedTarget = event.relatedTarget;
    if (relatedTarget && isInsideAny(relatedTarget)) {
      cancelClose();
      return;
    }

    focusInside = false;
    if (open || eventInsideSidebar(event)) scheduleClose();
  }

  function ensureObserver(): void {
    if (typeof MutationObserver === "undefined" || observerObserving) return;
    if (!observer) {
      observer = new MutationObserver(() => {
        if (settings.enabled && !destroyed) syncParts();
      });
    }
    const target = rootDocument.documentElement;
    if (!target) return;
    observer.observe(target, { childList: true, subtree: true });
    observerObserving = true;
  }

  function onDomContentLoaded(): void {
    // only re-apply root state when an earlier apply missed <html>; the
    // one-shot retry covers the disabled case where this listener is absent
    if (rootStatePending) applyRootState();
    ensureObserver();
    syncParts();
  }

  function onWindowLoad(): void {
    syncParts();
  }

  function onMotionChange(): void {
    reducedMotion = reducedMotionMedia?.matches ?? false;
  }

  function onCanHoverChange(): void {
    canHover = canHoverMedia?.matches ?? true;
  }

  function attachListeners(): void {
    if (listenersAttached || !win) return;

    rootDocument.addEventListener("pointermove", onPointerMove);
    rootDocument.addEventListener("focusin", onFocusIn);
    rootDocument.addEventListener("focusout", onFocusOut);
    rootDocument.addEventListener("DOMContentLoaded", onDomContentLoaded);
    win.addEventListener("load", onWindowLoad);
    listenersAttached = true;

    ensureObserver();

    reducedMotionMedia = matchMediaSafe(win, REDUCED_MOTION_QUERY);
    reducedMotion = reducedMotionMedia?.matches ?? false;
    reducedMotionMedia?.addEventListener("change", onMotionChange);

    canHoverMedia = matchMediaSafe(win, CAN_HOVER_QUERY);
    canHover = canHoverMedia?.matches ?? true;
    canHoverMedia?.addEventListener("change", onCanHoverChange);
  }

  function removeListeners(): void {
    if (!listenersAttached) return;

    rootDocument.removeEventListener("pointermove", onPointerMove);
    rootDocument.removeEventListener("focusin", onFocusIn);
    rootDocument.removeEventListener("focusout", onFocusOut);
    rootDocument.removeEventListener("DOMContentLoaded", onDomContentLoaded);
    win?.removeEventListener("load", onWindowLoad);

    observer?.disconnect();
    observer = null;
    observerObserving = false;

    reducedMotionMedia?.removeEventListener("change", onMotionChange);
    reducedMotionMedia = null;
    canHoverMedia?.removeEventListener("change", onCanHoverChange);
    canHoverMedia = null;

    listenersAttached = false;
  }

  function disable(): void {
    cancelClose();
    open = false;
    pointerInside = false;
    focusInside = false;
    lastPointerTarget = null;
    untagCurrent();
    removeHint();
    removeListeners();
    applyRootState();
  }

  return {
    setSettings(nextSettings: Settings): void {
      if (destroyed) return;
      const wasPendingClose = closeTimer !== null;
      settings = { ...nextSettings, hideDelay: clampHideDelay(nextSettings.hideDelay) };

      if (!settings.enabled) {
        disable();
        return;
      }

      applyRootState();
      attachListeners();
      syncParts();
      renderHint();

      if (wasPendingClose) scheduleClose();
    },

    refresh(): void {
      if (settings.enabled && !destroyed) syncParts();
    },

    destroy(): void {
      if (destroyed) return;
      cancelClose();
      open = false;
      pointerInside = false;
      focusInside = false;
      lastPointerTarget = null;
      untagCurrent();
      removeHint();
      removeListeners();
      detachRootRetry();
      destroyed = true;

      const html = rootDocument.documentElement;
      if (html) {
        const originalRail = originalRootAttrs.get(RAIL_ROOT_ATTR) ?? null;
        const originalHint = originalRootAttrs.get(RAIL_HINT_ATTR) ?? null;
        if (originalRail === null) html.removeAttribute(RAIL_ROOT_ATTR);
        else html.setAttribute(RAIL_ROOT_ATTR, originalRail);
        if (originalHint === null) html.removeAttribute(RAIL_HINT_ATTR);
        else html.setAttribute(RAIL_HINT_ATTR, originalHint);

        if (originalWidthValue === "") html.style.removeProperty(RAIL_WIDTH_VAR);
        else html.style.setProperty(RAIL_WIDTH_VAR, originalWidthValue, originalWidthPriority);
      }
    },

    isOpen(): boolean {
      return open;
    },

    isReducedMotion(): boolean {
      return reducedMotion;
    },
  };
}
