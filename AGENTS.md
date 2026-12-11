# Repository rules

## Commands

```sh
npm run build
npm run typecheck
npm run lint
npm test
npm run package
```

Build order is popup first (it clears `dist/`), content second (it must not wipe popup output). Content
output is a classic IIFE `content.js`; do not switch it to ESM. Content CSS is separate and must not
include Tailwind. Popup CSS uses Tailwind v4 plus `src/styles/tokens.css`. `dist/` is generated;
commit source icons under `public/icons`, not built output. Releases go to `release/`.

## Conventions

- Comments in English, informal but honest. Docs are clean English.
- No mocks, stubs, fake data, placeholders, dead code, `@ts-ignore`, `any`, or ESLint disables in
  shipped code. Chrome storage is mocked in tests only. No `TODO` markers.
- Settings have one source of truth: `chrome.storage.sync`, key `settings`. All stored values are
  untrusted and go through `coerceSettings` / `migrateSettings`. Shared additions belong in new
  `src/shared/` files; do not rewrite existing contracts casually.
- User-facing strings are localized in `src/popup/i18n.ts` with matching `en` + `ru`. Keep referenced
  and defined keys in sync. Extension listing strings live in `_locales/en` + `_locales/ru`.
- Do not mention this repository's agent workspace in code, comments, docs, commits, or PRs.

## FACEIT selectors and DOM

- Content matches `https://www.faceit.com/*` and `https://faceit.com/*`, at `document_start`.
- Sidebar: `aside[data-slot="sidebar"]`. Internal slots: `sidebar-header`, `sidebar-content`,
  `sidebar-footer`. Shell: `aside[data-slot="sidebar"]` sits in a wrapper; `main` is a sibling;
  shell parent is grid/flex. The app shell can be found from `aside[data-slot="sidebar"].closest(...)`
  only after checking structure; find the sidebar's wrapper with `aside.parentElement`, not hashed
  classes. If `aside[data-slot="sidebar"]` is absent (for example `/store`), no-op silently.
- Never target hashed per-deploy classes. Never remove sidebar DOM, replace it, or rely on native
  collapse. Keep content full width. Overlay z-index must stay **below 999**; FACEIT's dialog layer is 999. Portaled popups outside the sidebar may need to count as inside for auto-close. `/store` is not
  guaranteed to have a sidebar.
- Root attribute: `data-faceit-rail="on" | "off"`. Hint attribute: `data-faceit-rail-hint="on" |
"off"`. Width custom property: `--faceit-rail-width`. Disabled means leave FACEIT untouched except
  for extension-owned attributes/vars. `off` must restore shipped page layout when applied.
- Respect `prefers-reduced-motion`. Hide-delay, hover state machine, observer, and hint rendering are
  rail-team scope. `src/shared/rail.ts` is the contract; do not rename exports for a local shortcut.
- No keyboard command. Only FACEIT origin matching above; no other site injection.

## Leave clean contracts

`hideDelay` is milliseconds clamped to `0..2000`, `enabled` is master switch, `hint` controls edge
hint. `railWidth` is not part of settings. Later rail work should read `getSettings()` /
`onSettingsChanged()` rather than introducing another storage path. Popup components can be polished
later; keep this settings shell working.
