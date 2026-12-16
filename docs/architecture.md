# Architecture

## Product scope

FACEIT Sidebar Rail is a Manifest V3 browser extension for Edge/Chromium. On matching FACEIT pages,
FACEIT keeps its full width; the sidebar becomes an overlay revealed by hovering the configured edge
(left by default, right selectable; or keyboard-focusing into it) and closes after `hideDelay`. A thin edge hint shows where to point.
Settings are available in a React toolbar popup. Both English and Russian are supported.

**Implemented:** MV3 manifest + two-build pipeline; generated icons; localized extension
name/description; shared validated settings; the full rail engine (discovery/tagging, hover/focus
state machine, portaled-popup inside-union, hide-delay timer, shadow-DOM hint, `MutationObserver`
remounts, disabled/destroy restore) with overlay CSS; the redesigned React popup; tests; packaging;
documentation. Live verification injected the built `dist/` into real FACEIT pages via the browser
and measured grid/transform/hint/restore behavior. Loading unpacked in Edge still requires the
user's own action in `edge://extensions` - the build cannot perform that step, and no claim is
made that it was done by automation.

## Stack decision

Keep **Vite + React 19 + Tailwind CSS v4**. No Next.js migration.

### Current stack evidence

- The interrupted scaffold already selected Vite 7, React 19.3, React DOM 19.3, Tailwind v4.3,
  TypeScript strict mode, vitest, and Testing Library. Requirements explicitly call for a React
  popup `main.tsx`, `App`, classic MV3 content output, and minimal reuse of correct work.
- React's documented client root is `createRoot(domNode).render(<App />)`; no server rendering or
  router is needed. Verified against current React docs through Context7, with Ref fallback.
- Vite documents `build.lib`, `formats: ['iife']`, `cssFileName`, `publicDir`, `emptyOutDir`, and
  separate HTML builds. Its library mode requires an explicit entry and emits CSS when CSS is
  imported. Context7 served current Vite 7 docs; installed version is Vite 7.3.x.
- Chrome documents that Manifest V3 content scripts are classic, not ES modules. Statically declared
  content scripts can inject CSS + JS at `document_start`; CSS injection occurs before DOM
  construction. MV3 action popups are ordinary extension pages. `storage` permission + `storage.sync`
  - `storage.onChanged` are the intended persistence mechanism. Verified against Chrome docs.
- Tailwind v4 uses `@import "tailwindcss"`, `@theme`, and `@tailwindcss/vite`; shared tokens remain
  plain CSS custom properties. Verified against current Tailwind docs. No external fonts or runtime
  CDN assets are used.
- The extension needs exactly one small popup page and one content script. There are no server
  components, server actions, API routes, cookies, rewrites, redirects, dynamic server routes, SSR,
  ISR, Next Image optimization, app router pages, or request-time server rendering to gain.

### Next.js static-export alternative

Next.js was checked honestly against current official docs through Context7 + Ref. `output: 'export'`
is supported: `next build` emits static HTML/CSS/JS into `out/`, and statically rendered Server
Components are rendered at build time. A client-only popup would likely render fine if emitted HTML
references were made relative to `chrome-extension://`, and `distDir`/copy steps could rename `out`.
**That does not reject Next.js on output format alone.** The rejection rests on required shape and
avoidable complexity:

1. **It does not produce this extension's required content-script artifact.** Next.js static export
   emits web pages, not a standalone classic IIFE `content.js`. Manifest V3 content scripts cannot be
   ESM, so a separate Vite/Rollup/esbuild content pipeline would still be required. The current Vite
   content build already solves that part.
2. **Popup output needs MV3-specific cleanup.** Next emits multi-page output and `_next` assets;
   absolute `/_next` references are wrong under `chrome-extension://`, assetPrefix or generated-HTML
   rewrites are needed, and only `popup.html` plus referenced assets should remain. Vite's single-page
   popup output is closer to Chrome's contract.
3. **No server feature justifies the framework.** Static-export restrictions are irrelevant here, but
   the extra Next runtime, router, build pipeline, dependencies, configuration, and conventions still
   add work. A one-page React popup does not need file routing or Next server capabilities.
4. **One tested pipeline is safer.** Keeping both surfaces in Vite preserves explicit `emptyOutDir`
   ordering, fixed `content.js` / `content.css` / `popup.html` names, MV3 manifest sanity checks, and
   smaller reproducible packaging. Vite does not promise Next features this extension would leave
   unused.

The choice is based on source-verified framework constraints and this concrete one-popup + one-classic-
content-script deliverable, not on claiming Next.js cannot ever build a browser extension.

## Build outputs and data flow

```text
src/popup/popup.html + main.tsx + App.tsx + popup.css
        │  Vite page build; emptyOutDir=true; public/ copied
        ▼
dist/popup.html + generated popup JS/CSS + icons + _locales
        │
        │  Vite lib build; emptyOutDir=false; iife; cssFileName=content
        ▼  + content.js + content.css
scripts/build.mjs adds manifest.json; verifies referenced files + PNG + locales
```

**Popup:** reads `getSettings()`, renders `enabled`, `side`, `hint`, `hideDelay`, writes patches with
`updateSettings()`, listens with `onSettingsChanged()`, and unsubscribes on unmount. `hideDelay` is
clamped by shared validation to integer milliseconds `0..2000`. Browser sync persists according to
Edge profile policy; `chrome.storage.sync` is still the only extension storage path.

**Content:** `src/content/index.ts` subscribes via `onSettingsChanged` before reading
`getSettings` (a change arriving during the initial read wins over the stale result) and delegates
to `createRailEngine` in `src/content/rail-engine.ts`. The engine sets `data-faceit-rail="on|off"`
from `enabled`, `data-faceit-rail-hint="on|off"` from `hint`, `data-faceit-rail-side="left|right"` from
`side`, and `--faceit-rail-width` (measured
from the real sidebar when available, fallback `224px`). It discovers
`aside[data-slot="sidebar"]` -> parent wrapper -> first grid/flex ancestor containing `main`,
tags wrapper/shell with extension-owned attributes, and on `/store` (no sidebar) never tags
anything or shows a hint. Precision on "no-op" there: while `enabled`, the engine's listeners
and `MutationObserver` are still attached (that is how a late-mounted sidebar gets picked up),
but each mutation batch then costs one `aside` query that finds nothing, and pointer moves away
from the configured edge return before any popup scan - so the cost on sidebar-less pages is the
observer plus those cheap checks, not layout work. When disabled, no listeners or observer are
attached at all. If `<html>` does not exist yet when settings land, a one-shot `DOMContentLoaded` retry
applies the owed root state exactly once (MV3 `document_start` normally guarantees
`documentElement`, but the engine does not depend on it).

**Rail contract:** `src/shared/rail.ts` exports `RAIL_ROOT_ATTR`, `RAIL_OFF`, `RAIL_ON`,
`RAIL_WIDTH_VAR`, `RAIL_WIDTH_PX`, `RAIL_HINT_ATTR`, and `RAIL_SIDE_ATTR` (values `RAIL_SIDE_LEFT` /
`RAIL_SIDE_RIGHT`). The content stylesheet does not leak
Tailwind into FACEIT; it keys off the engine-tagged `data-faceit-rail-*` attributes (z-index 990,
below FACEIT's 999 dialog layer) and kills transitions under `prefers-reduced-motion`.

**Matching:** `https://www.faceit.com/*`, `https://faceit.com/*`. **Permissions:** `storage` only.
**Run time:** `document_start`. **Content output:** classic script `content.js`, not `type=module`.
**Overlay reserved z-index:** below 999. **Forbidden selectors:** hashed per-deploy classes. **Stable
selectors:** `aside[data-slot="sidebar"]`, `sidebar-header`, `sidebar-content`, `sidebar-footer`, and
structural relations; wrapper = `aside.parentElement`; shell contains `main`. The engine collapses
the app-shell grid's first track to `0` without removing DOM (CSS gated on
`html[data-faceit-rail="on"]`). `/store` may have no sidebar: no tags and no hint appear (see the
cheap-path note above for what still runs). Portaled
`[role="dialog"]` panels can sit outside `aside`; auto-close treats pointers inside open
relevant portals as inside, while focus counts only inside the sidebar/hint itself (portals stay
visible on their own). The friends tray (`[data-dialog-type="TRAY"][role="dialog"]`, portaled inside
`main` and anchored to main's edge) is offset in the rail stylesheet so the shell collapse does not
drag it over the rail, and an SPA route change (href change via observer/pointermove/popstate)
clears the inside state gathered on the previous page. FACEIT dialog layer z-index is 999.

## Schema reconciliation

Owner-required user controls are **rail enabled** (`enabled`), **sidebar side** (`side`, schema v2),
**edge hint shown** (`hint`), **delay before opening** (`openDelay`, schema v3), and **delay before closing** (`hideDelay`). `hint` was added. `railWidth` was removed because no rail
team contract reads it; FACEIT's current sidebar width is `224`, exposed as a fixed contract value,
not a hidden user setting. Malformed fields fall back independently. Legacy `railWidth` values are
ignored. `version` is `3`; the registered v1 -> v2 migration stamps `side: "left"` losslessly, and
the v2 -> v3 migration stamps `openDelay: 0` (v2 opened instantly, so existing users keep instant
opening until they choose a dwell). Ordered `migrations`, `migrateSettings`, `coerceSettings`, and `updateSettings` remain the path for
future schema changes.

## Explicit boundaries

- The rail engine (`src/content/rail-engine.ts`, `src/content/content.css`) owns hover open/close,
  `hideDelay` timing, DOM tagging, observer remounts, hint UI, and portaled-popup checks. It
  consumes shared settings + `src/shared/rail.ts` and must not create another source of truth.
- The popup (`src/popup/`) owns the settings UI and design system. It reads/writes only through
  shared `getSettings()` / `updateSettings()` / `onSettingsChanged()`; its only direct `chrome.*`
  use outside storage is the read-only `chrome.runtime.getManifest` / `getURL` header version/icon.
- `src/shared` additions should be new files; contracts here should not be rewritten casually.
  The shared integer clamp lives in `src/shared/clamp.ts`.
