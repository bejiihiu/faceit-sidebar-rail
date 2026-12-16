import {
  RAIL_HINT_ATTR,
  RAIL_OFF,
  RAIL_ON,
  RAIL_ROOT_ATTR,
  RAIL_SIDE_ATTR,
  RAIL_SIDE_LEFT,
  RAIL_SIDE_RIGHT,
  RAIL_WIDTH_PX,
  RAIL_WIDTH_VAR,
} from "../shared/rail";
import { clampInt } from "../shared/clamp";
import {
  HIDE_DELAY_RANGE,
  OPEN_DELAY_RANGE,
  type Settings,
} from "../shared/settings";
import { detectLocale, translate } from "../popup/i18n";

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

// the friends tray measured live: a portaled role=dialog inside main with
// data-dialog-type="TRAY" (Base UI), anchored to main's left edge - not a
// hashed class, so this hook is as stable as the sidebar's data-slots
const FRIENDS_TRAY_SELECTOR = '[data-dialog-type="TRAY"][role="dialog"]';

// hit area is deliberately close to the visible pill: an 8x56 host around
// a 4x48 pill, so the invisible strip only overhangs the pill by 2px on
// each side and 4px top/bottom instead of swallowing a wide edge strip.
// coarse pointers flip that around: a 44px transparent target, pill painted
// by ::after so fingers get something tappable without a fat visible blob
function hintStyle(side: string): string {
  return `
:host {
  position: fixed;
  top: 50%;
  ${side === RAIL_SIDE_RIGHT ? "right: 0;" : "left: 0;"}
  z-index: 989;
  display: block;
  width: 8px;
  height: 56px;
  transform: translateY(-50%);
  pointer-events: auto;
}
.hint {
  display: block;
  width: 4px;
  height: 48px;
  margin: 4px auto;
  padding: 0;
  border: 0;
  appearance: none;
  border-radius: 999px;
  background: var(--rail-accent, #ff5b00);
  box-shadow: 0 0 0 1px var(--rail-accent-wash, rgba(255, 91, 0, 0.14));
  cursor: pointer;
}
.hint:focus-visible {
  outline: 2px solid var(--rail-accent, #ff5b00);
  outline-offset: 2px;
}
@media (pointer: coarse) {
  :host {
    width: 44px;
    min-width: 44px;
    min-height: 44px;
  }
  .hint {
    position: relative;
    width: 44px;
    min-width: 44px;
    height: 56px;
    min-height: 44px;
    margin: 0 auto;
    background: transparent;
    box-shadow: none;
  }
  .hint::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 4px;
    height: 48px;
    transform: translate(-50%, -50%);
    border-radius: 999px;
    background: var(--rail-accent, #ff5b00);
    box-shadow: 0 0 0 1px var(--rail-accent-wash, rgba(255, 91, 0, 0.14));
  }
}
@media (prefers-reduced-motion: reduce) {
  :host { transition: none; }
}`;
}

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

// same deal for the open dwell: junk falls back to opening instantly
export function clampOpenDelay(value: number): number {
  return clampInt(value, OPEN_DELAY_RANGE, OPEN_DELAY_RANGE.min);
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

function findShellMain(
  shell: HTMLElement,
  wrapper: HTMLElement,
): HTMLElement | null {
  for (const main of shell.querySelectorAll<HTMLElement>("main")) {
    if (!wrapper.contains(main)) return main;
  }
  return null;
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
    // style is already read here, so these extra rejections are free: an
    // opacity:0 or pointer-events:none candidate is not visibly open
    const style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (style.opacity === "0" || style.pointerEvents === "none") return false;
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
    version: 3,
    enabled: false,
    hint: false,
    hideDelay: 250,
    openDelay: 0,
    side: "left",
  };
  let hintStyleElement: HTMLStyleElement | null = null;
  // last href we have accounted for; an SPA route change invalidates the
  // focus/pointer state that was gathered on the previous page
  let lastHref = win?.location?.href ?? "";
  let currentSidebar: HTMLElement | null = null;
  let currentWrapper: HTMLElement | null = null;
  let currentShell: HTMLElement | null = null;
  let currentMain: HTMLElement | null = null;
  let hintHost: HTMLElement | null = null;
  let hintButton: HTMLButtonElement | null = null;
  let hintClickAttached = false;
  // rail opened explicitly via the hint (the touch path, where hover can
  // never close it again). While set, incidental leave triggers
  // (blur/focusout/window-exit) must not schedule a close; only an explicit
  // close - hint toggle, tap outside, Escape - clears it. A real mouse
  // pointermove leaving the rail clears it too, so desktop hint clicks
  // keep the normal hover-leave timing.
  let manualOpen = false;
  let open = false;
  let pointerInside = false;
  let focusInside = false;
  let lastPointerTarget: EventTarget | null = null;
  let closeTimer: number | null = null;
  let pendingOpenTimer: number | null = null;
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
    [RAIL_SIDE_ATTR, root?.getAttribute(RAIL_SIDE_ATTR) ?? null],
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

  function isRightSide(): boolean {
    return settings.side === RAIL_SIDE_RIGHT;
  }

  function friendsTrayOpen(): boolean {
    const tray = rootDocument.querySelector<HTMLElement>(FRIENDS_TRAY_SELECTOR);
    return tray !== null && popupIsOpen(tray);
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

  function cancelPendingOpen(): void {
    if (pendingOpenTimer !== null) {
      win?.clearTimeout(pendingOpenTimer);
      pendingOpenTimer = null;
    }
  }

  function renderOpen(): void {
    hintButton?.setAttribute("aria-expanded", open ? "true" : "false");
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
    // actually opening makes any dwell timer moot - this is also the
    // bypass path for focus/hint opens, which must not wait out openDelay
    cancelPendingOpen();
    open = true;
    renderOpen();
  }

  function closeRail(): void {
    cancelClose();
    cancelPendingOpen();
    open = false;
    manualOpen = false;
    renderOpen();
  }

  // edge hover with a dwell: the timer starts once when the pointer enters
  // the edge zone and later moves inside the zone do not restart it, or a
  // slow crawl along the edge would put opening off forever. Leaving the
  // zone cancels via the pointermove/window-exit paths, and the fire-time
  // recheck keeps a stale timer from opening the rail on its own.
  function schedulePendingOpen(): void {
    if (destroyed || !settings.enabled || open) return;
    const openDelay = clampOpenDelay(settings.openDelay);
    if (openDelay === 0) {
      openRail();
      return;
    }
    if (pendingOpenTimer !== null) return;
    if (!win) {
      openRail();
      return;
    }
    pendingOpenTimer = win.setTimeout(() => {
      pendingOpenTimer = null;
      if (destroyed || !settings.enabled || open || !canHover) return;
      if (!pointerInside) return;
      openRail();
    }, openDelay);
  }

  function isInsideCurrent(): boolean {
    if (pointerInside) return true;
    // Sidebar focus counts as inside for keyboard users - except while the
    // friends tray is open. The tray is a portal that stays fully usable on
    // its own, so focus parked on its sidebar trigger must not pin the rail
    // open forever after the pointer has left (live bug, 2026-12-13).
    // Focus state is event-driven (focusin/focusout) rather than re-read
    // from activeElement here, so a route change can invalidate it cleanly.
    if (focusInside && !friendsTrayOpen()) return true;
    return lastPointerTarget ? isInsideAny(lastPointerTarget) : false;
  }

  function scheduleClose(): void {
    if (!settings.enabled || !open || destroyed) return;
    cancelClose();

    // a hint-opened (touch) rail only closes explicitly - see manualOpen
    if (manualOpen) return;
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

  // SPA navigation (pushState/popstate) fires no focusout when the focused
  // sidebar node survives the route change, so the inside state gathered on
  // the old page would pin the rail open on the new one. Detect the href
  // change, drop that stale state, and let the normal close timing run -
  // unless the pointer is physically over the rail right now.
  function onRouteChange(): void {
    let href = "";
    try {
      href = win?.location?.href ?? "";
    } catch {
      href = "";
    }
    if (href === lastHref) return;
    lastHref = href;
    // a pending dwell belongs to the previous page - kill it even though
    // the rail is closed here and the open-rail path below would bail
    cancelPendingOpen();
    if (!settings.enabled || destroyed || !open) return;
    focusInside = false;
    manualOpen = false;
    if (!pointerInside) {
      lastPointerTarget = null;
      scheduleClose();
    }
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
    // <html> may not have existed when listeners first attached
    if (listenersAttached && !pointerLeaveTarget) {
      pointerLeaveTarget = rootDocument.documentElement;
      pointerLeaveTarget?.addEventListener("pointerleave", onWindowExit);
    }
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
    html.setAttribute(
      RAIL_SIDE_ATTR,
      settings.side === RAIL_SIDE_RIGHT ? RAIL_SIDE_RIGHT : RAIL_SIDE_LEFT,
    );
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
    currentMain = null;

    if (wrapper) untagWrapper(wrapper);
    if (shell) untagShell(shell);
  }

  function hintAriaLabel(): string {
    // the hint lives on the FACEIT page, so the site language wins; only
    // fall back to the browser language when the page does not declare one
    const siteLang = rootDocument.documentElement?.lang ?? "";
    const navLang =
      win?.navigator?.language ??
      rootDocument.defaultView?.navigator?.language ??
      "";
    return translate(detectLocale(siteLang || navLang), "hintAriaLabel");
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
      // a side flip while the hint exists just rewrites the shadow style
      const nextStyle = hintStyle(settings.side);
      if (hintStyleElement && hintStyleElement.textContent !== nextStyle) {
        hintStyleElement.textContent = nextStyle;
      }
      return;
    }
    if (hintHost) removeHint();

    hintHost = rootDocument.createElement("div");
    hintHost.setAttribute(RAIL_HINT_HOST_ATTR, RAIL_ON);
    const shadow = hintHost.attachShadow({ mode: "open" });

    const style = rootDocument.createElement("style");
    style.textContent = hintStyle(settings.side);
    hintStyleElement = style;
    // a real button, not a clickable div: keyboard-focusable, Enter/Space
    // fire click natively, and assistive tech gets a name + expanded state
    const hint = rootDocument.createElement("button");
    hint.type = "button";
    hint.className = "hint";
    hint.setAttribute("aria-label", hintAriaLabel());
    hint.setAttribute("aria-expanded", open ? "true" : "false");
    hintButton = hint;
    shadow.append(style, hint);

    hintHost.addEventListener("click", onHintClick);
    hintClickAttached = true;
    (rootDocument.body ?? rootDocument.documentElement)?.append(hintHost);
  }

  function removeHint(): void {
    if (hintHost && hintClickAttached) hintHost.removeEventListener("click", onHintClick);
    hintHost?.remove();
    hintHost = null;
    hintButton = null;
    hintStyleElement = null;
    hintClickAttached = false;
  }

  function onHintClick(): void {
    if (!settings.enabled || destroyed) return;
    // a click is explicit intent - never make it wait out the open dwell
    cancelPendingOpen();
    // toggle: a touch-opened rail has no hover-leave path, so the hint
    // itself has to be able to close it again
    if (open) {
      closeRail();
      return;
    }
    manualOpen = true;
    openRail();
    // openRail can bail without parts (no sidebar); don't stay "manual"
    // for a following focus/hover open in that case
    if (!open) manualOpen = false;
  }

  // cheap recheck for mutation batches: the cached refs only need
  // connection/containment/our-tag checks - no computed-style ancestor
  // walk and no rect measurement. Any sign of a remount (disconnected,
  // reparented, main gone, tags stripped) falls through to the full
  // rediscovery below, which is what the remount tests exercise.
  function partsUnchanged(): boolean {
    if (
      !currentSidebar ||
      !currentWrapper ||
      !currentShell ||
      !currentMain ||
      !currentSidebar.isConnected ||
      !currentWrapper.isConnected ||
      !currentShell.isConnected ||
      !currentMain.isConnected
    ) {
      return false;
    }
    return (
      currentSidebar.parentElement === currentWrapper &&
      currentShell.contains(currentWrapper) &&
      currentShell.contains(currentMain) &&
      !currentWrapper.contains(currentMain) &&
      currentWrapper.getAttribute(RAIL_WRAPPER_ATTR) === RAIL_ON &&
      currentWrapper.getAttribute(RAIL_OPEN_ATTR) === (open ? RAIL_ON : RAIL_OFF) &&
      currentShell.getAttribute(RAIL_SHELL_ATTR) === RAIL_ON
    );
  }

  function syncParts(): RailParts | null {
    onRouteChange();
    if (!settings.enabled || destroyed) return null;

    if (partsUnchanged()) {
      renderHint();
      return {
        sidebar: currentSidebar as HTMLElement,
        wrapper: currentWrapper as HTMLElement,
        shell: currentShell as HTMLElement,
      };
    }

    const parts = findRailParts(rootDocument);
    if (!parts) {
      const previousWrapper = currentWrapper;
      const previousShell = currentShell;
      currentSidebar = null;
      currentWrapper = null;
      currentShell = null;
      currentMain = null;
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
    currentMain = findShellMain(parts.shell, parts.wrapper);

    setOwnedAttr(currentWrapper, RAIL_WRAPPER_ATTR, RAIL_ON);
    setOwnedAttr(currentWrapper, RAIL_OPEN_ATTR, open ? RAIL_ON : RAIL_OFF);
    setOwnedAttr(currentShell, RAIL_SHELL_ATTR, RAIL_ON);
    measureSidebar(currentSidebar);
    renderHint();

    return parts;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!settings.enabled || destroyed || !canHover) return;

    onRouteChange();
    const viewportWidth =
      win?.innerWidth ?? rootDocument.documentElement?.clientWidth ?? 0;
    const atEdge =
      Number.isFinite(event.clientX) &&
      (isRightSide()
        ? event.clientX >= viewportWidth - EDGE_TRIGGER_PX
        : event.clientX <= EDGE_TRIGGER_PX);
    lastPointerTarget = event.target;

    // fast path: a closed rail with the pointer away from the edge only
    // needs the cheap parts check - scanning every open popup (selector
    // query + computed style per candidate) on every mousemove is the
    // always-on cost this avoids. Over a part still opens, as before;
    // over an unrelated popup on a closed rail no longer opens it (when
    // the rail is open the full inside-union check below still applies).
    if (!open && !atEdge) {
      pointerInside = eventInside(event, insideRoots(), []);
      if (pointerInside) openRail();
      else cancelPendingOpen();
      return;
    }

    pointerInside = atEdge || eventInsideUnion(event);

    if (pointerInside && open) openRail();
    // closed + at the edge is the dwell path; with openDelay 0 this is
    // just the old synchronous openRail, byte for byte
    else if (pointerInside) schedulePendingOpen();
    else cancelPendingOpen();

    if (!pointerInside && open) {
      // a real mouse leave ends any hint-opened/manual state, so the
      // normal hideDelay timing takes over again on desktop
      manualOpen = false;
      scheduleClose();
    }
  }

  function onPointerDown(event: PointerEvent): void {
    if (!settings.enabled || destroyed || !open) return;
    // tap-outside close is for rails hover cannot close: a hint-opened
    // rail (manualOpen) or a touch-only device where pointermove is
    // gated off entirely. Mouse hover-opened rails keep their timing.
    if (!manualOpen && canHover) return;
    if (eventInsideUnion(event)) {
      cancelClose();
      return;
    }
    closeRail();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!settings.enabled || destroyed || !open) return;
    if (event.key !== "Escape") return;
    // a FACEIT dialog/menu owns Escape while it is open - closing the
    // rail underneath it would fight the dialog's own handler
    if (currentPopups().length > 0) return;
    // only from inside the rail/sidebar (hint button counts as ours);
    // Escape elsewhere belongs to the page
    const roots = [currentSidebar, currentWrapper, hintHost].filter(
      (el): el is HTMLElement => el !== null,
    );
    if (!eventInside(event, roots, []) && !isInsideAny(rootDocument.activeElement)) {
      return;
    }
    closeRail();
    // do not leave focus on a now-hidden sidebar item; the hint stays
    // visible, so only blur focus that was inside sidebar/wrapper
    const active = rootDocument.activeElement;
    const sidebarRoots = [currentSidebar, currentWrapper].filter(
      (el): el is HTMLElement => el !== null,
    );
    if (active instanceof HTMLElement && isInsideTarget(active, sidebarRoots, [])) {
      active.blur();
    }
  }

  function onWindowExit(): void {
    if (!settings.enabled || destroyed) return;
    // leaving the window also leaves the edge zone, so a pending dwell
    // dies here too instead of opening a rail nobody is hovering
    cancelPendingOpen();
    if (!open) {
      pointerInside = false;
      lastPointerTarget = null;
      return;
    }
    // pointer/focus state below describes a pointer that has left the
    // window - clear the pointer half first, otherwise scheduleClose's
    // inside-current recheck would see the stale inside target and
    // refuse to ever close. Focus inside still counts as inside.
    pointerInside = false;
    lastPointerTarget = null;
    scheduleClose();
  }

  function onFocusIn(event: FocusEvent): void {
    if (!settings.enabled || destroyed) return;

    onRouteChange();
    syncParts();
    // focus counts as inside only in the sidebar/hint itself, never in a
    // portaled popup: popups (tray, notifications, search) stay visible on
    // their own, so their focus must not pin the rail underneath them
    const focusRoots = [currentSidebar, currentWrapper, hintHost].filter(
      (el): el is HTMLElement => el !== null,
    );
    focusInside = eventInside(event, focusRoots, []);
    // keyboard focus into the sidebar is explicit - no dwell, cancel any
    // pending edge-open timer and open right away (openRail cancels too)
    if (eventInsideSidebar(event)) {
      cancelPendingOpen();
      openRail();
    } else if (focusInside) cancelClose();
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

  let pointerLeaveTarget: HTMLElement | null = null;

  function attachListeners(): void {
    if (listenersAttached || !win) return;

    rootDocument.addEventListener("pointermove", onPointerMove);
    rootDocument.addEventListener("pointerdown", onPointerDown);
    rootDocument.addEventListener("keydown", onKeyDown);
    rootDocument.addEventListener("focusin", onFocusIn);
    rootDocument.addEventListener("focusout", onFocusOut);
    rootDocument.addEventListener("DOMContentLoaded", onDomContentLoaded);
    // pointerleave on <html> is the "pointer left the window" signal
    // (it does not bubble from descendants), document covers events
    // targeted at the document itself, window blur covers moving focus
    // to browser chrome - scheduleClose dedupes repeat delivery
    rootDocument.addEventListener("pointerleave", onWindowExit);
    pointerLeaveTarget = rootDocument.documentElement;
    pointerLeaveTarget?.addEventListener("pointerleave", onWindowExit);
    win.addEventListener("blur", onWindowExit);
    win.addEventListener("load", onWindowLoad);
    win.addEventListener("popstate", onRouteChange);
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
    rootDocument.removeEventListener("pointerdown", onPointerDown);
    rootDocument.removeEventListener("keydown", onKeyDown);
    rootDocument.removeEventListener("focusin", onFocusIn);
    rootDocument.removeEventListener("focusout", onFocusOut);
    rootDocument.removeEventListener("DOMContentLoaded", onDomContentLoaded);
    rootDocument.removeEventListener("pointerleave", onWindowExit);
    pointerLeaveTarget?.removeEventListener("pointerleave", onWindowExit);
    pointerLeaveTarget = null;
    win?.removeEventListener("blur", onWindowExit);
    win?.removeEventListener("load", onWindowLoad);
    win?.removeEventListener("popstate", onRouteChange);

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
    cancelPendingOpen();
    open = false;
    manualOpen = false;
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
      const previousSide = settings.side;
      settings = {
        ...nextSettings,
        hideDelay: clampHideDelay(nextSettings.hideDelay),
        openDelay: clampOpenDelay(nextSettings.openDelay),
        side: nextSettings.side === RAIL_SIDE_RIGHT ? RAIL_SIDE_RIGHT : RAIL_SIDE_LEFT,
      };

      if (!settings.enabled) {
        disable();
        return;
      }

      applyRootState();
      attachListeners();
      syncParts();
      renderHint();

      // a side flip moves the wrapper to the other viewport edge; close
      // cleanly instead of leaving it half-open on the wrong side, and
      // kill any pending dwell aimed at the old edge even while closed
      if (settings.side !== previousSide) {
        cancelPendingOpen();
        if (open) {
          closeRail();
          pointerInside = false;
          focusInside = false;
          lastPointerTarget = null;
        }
      }

      if (wasPendingClose) scheduleClose();
    },

    refresh(): void {
      if (settings.enabled && !destroyed) syncParts();
    },

    destroy(): void {
      if (destroyed) return;
      cancelClose();
      cancelPendingOpen();
      open = false;
      manualOpen = false;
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
        const originalSide = originalRootAttrs.get(RAIL_SIDE_ATTR) ?? null;
        if (originalRail === null) html.removeAttribute(RAIL_ROOT_ATTR);
        else html.setAttribute(RAIL_ROOT_ATTR, originalRail);
        if (originalHint === null) html.removeAttribute(RAIL_HINT_ATTR);
        else html.setAttribute(RAIL_HINT_ATTR, originalHint);
        if (originalSide === null) html.removeAttribute(RAIL_SIDE_ATTR);
        else html.setAttribute(RAIL_SIDE_ATTR, originalSide);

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
