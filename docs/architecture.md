# Architecture

## Product scope

FACEIT Sidebar Rail is a Manifest V3 browser extension for Edge/Chromium. On matching FACEIT pages,
FACEIT keeps its full width; the left sidebar is intended to become an overlay revealed by hovering
the left edge. A thin edge hint can show where to point. Settings are available in a React toolbar
popup. Both English and Russian are supported.

**Implemented in this foundation:** MV3 manifest + two-build pipeline; generated icons; localized
extension name/description; shared validated settings; content-script initialization + subscription;
root attribute + width + hint contract; React popup settings shell; popup `en`/`ru`; tests; packaging;
documentation.

**Not implemented here:** hover state machine; FACEIT DOM wrapping; sidebar transforms; hint rendering;
rail CSS; portaled-popup detection; mutation observation; live browser verification. The content
stylesheet currently contains a minimal `prefers-reduced-motion` scaffold rule. No claim is made that
the sidebar actually slides in/out yet. `hideDelay`, `hint`, `enabled`, and `RAIL_HINT_ATTR` are ready
for the rail agent; `hideDelay` is not consumed by this foundation.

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

**Popup:** reads `getSettings()`, renders `enabled`, `hint`, `hideDelay`, writes patches with
`updateSettings()`, listens with `onSettingsChanged()`, and unsubscribes on unmount. `hideDelay` is
clamped by shared validation to integer milliseconds `0..2000`. Browser sync persists according to
Edge profile policy; `chrome.storage.sync` is still the only extension storage path.

**Content:** registers `onSettingsChanged`, reads `getSettings`, sets `data-faceit-rail="on|off"`
from `enabled`, `data-faceit-rail-hint="on|off"` from `hint`, and sets `--faceit-rail-width` to
`224px`. On FACEIT `/store`, absence of `aside[data-slot="sidebar"]` is harmless because this
foundation does not query or modify FACEIT DOM. Silent no-op on pages without a sidebar remains a
contract for the rail agent.

**Rail contract:** `src/shared/rail.ts` exports `RAIL_ROOT_ATTR`, `RAIL_OFF`, `RAIL_ON`,
`RAIL_WIDTH_VAR`, `RAIL_WIDTH_PX`, `RAIL_HINT_ATTR`, and `RailState`. The content stylesheet does
not leak Tailwind into FACEIT. The `prefers-reduced-motion` scaffold kills sidebar transition when
root `data-faceit-rail="on"`; rail-team CSS/JS must honor reduced motion on wrapper transforms too.

**Matching:** `https://www.faceit.com/*`, `https://faceit.com/*`. **Permissions:** `storage` only.
**Run time:** `document_start`. **Content output:** classic script `content.js`, not `type=module`.
**Overlay reserved z-index:** below 999. **Forbidden selectors:** hashed per-deploy classes. **Stable
selectors:** `aside[data-slot="sidebar"]`, `sidebar-header`, `sidebar-content`, `sidebar-footer`, and
structural relations; wrapper = `aside.parentElement`; shell contains `main`. The app shell grid/flex
will need collapsing its first track to full width without removing DOM. `/store` may have no
sidebar. Portaled `[role="dialog"]` panels can sit outside `aside`; rail-team auto-close must treat
pointers inside open relevant portals as inside. FACEIT dialog layer z-index is 999.

## Schema reconciliation

Owner-required user controls are **rail enabled** (`enabled`), **edge hint shown** (`hint`), and
**delay before closing** (`hideDelay`). `hint` was added. `railWidth` was removed because no rail
team contract reads it; FACEIT's current sidebar width is `224`, exposed as a fixed contract value,
not a hidden user setting. Malformed fields fall back independently. Legacy `railWidth` values are
ignored. `version` remains `1`; ordered `migrations`, `migrateSettings`, `coerceSettings`, and
`updateSettings` remain intact for future schema changes.

## Explicit boundaries

- Rail-engine team owns `src/content/rail-engine` / `src/content/rail`, hover open/close, timing,
  `hideDelay`, DOM tagging, observer, hint UI, portaled-popup checks, a11y refinements, and rail CSS.
  It consumes shared settings + `src/shared/rail.ts`; it should not create another source of truth.
- Popup-design team owns visual polish, component refinement, design-system alignment, and a full
  a11y/design audit. Current labels, descriptions, clamping, persistence, and `en/ru` wiring work.
- `src/shared` additions should be new files; contracts here should not be rewritten.
- Content currently does not hide FACEIT's sidebar, shift content, render hints, or apply rail
  positioning. Do not infer those from the root attr until rail CSS + engine land.
