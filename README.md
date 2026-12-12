# FACEIT Sidebar Rail

A Manifest V3 extension for Edge, Chrome, and Firefox that turns FACEIT's sidebar into a hover-revealed overlay
rail anchored to the left edge by default (the right edge is selectable in settings). The page keeps its full width: pointing at the configured edge (or focusing/keyboard-navigating into
the sidebar) slides the sidebar over the content, and it closes again after the configured hide
delay. A thin grab-handle hint marks the configured edge. This repository ships the full extension:
two-pass Vite build, shared validated settings, the rail engine (`src/content/rail-engine.ts` +
`content.css`), the redesigned React popup (`en`/`ru`), generated icons, tests, and packaging.

Live verification injected the built `dist/` into real FACEIT pages (matchmaking, home, `/store`)
and measured the grid collapse, transforms, hint, and disabled restore. Loading the unpacked
extension in Edge still requires the user action in "Try it in Edge" below - that step is not
something the build can perform for you.

## Requirements

- Node 24
- npm 11
- Microsoft Edge, Google Chrome, or Firefox 140+ (desktop) for local loading

## Commands

```sh
npm ci
npm run build
npm run typecheck
npm run lint
npm test
npm run package
```

- `npm run build` emits an unpacked extension in `dist/`.
- `npm test` runs vitest tests; Chrome storage is mocked in tests only.
- `npm run package` builds and creates `release/faceit-sidebar-rail-<version>.zip` (edge).
- `npm run build:chrome` / `build:firefox` / `build:chrome-selfhosted` / `build:firefox-selfhosted`
  emit `dist-chrome/`, `dist-firefox/`, `dist-chrome-selfhosted/`, `dist-firefox-selfhosted/`;
  matching `package*` scripts produce the suffixed zips (plus `.xpi` / signed `.crx` where
  applicable) and regenerate the Pages update manifests under `updates/`. `npm run package:all`
  does every target. See `docs/updates.md` for which channel auto-updates where,
  and `docs/automation.md` for the tag-triggered GitHub Actions release
  workflow (gate job, store publishing, GitHub Secrets inventory).
- `npm run icons` regenerates the committed 16/32/48/128 PNG icons from `scripts/generate-icons.mjs`.

## Try it in Edge, Chrome, or Firefox

Store installs (Edge Add-ons, Chrome Web Store, AMO) update automatically
after each certified version publishes — details in `docs/updates.md`.
For a local unpacked load:

1. Pick the build for your browser: `npm run build` (Edge/`dist/`),
   `npm run build:chrome` (`dist-chrome/`), `npm run build:firefox`
   (`dist-firefox/`), or a `-selfhosted` variant.
2. Edge: `edge://extensions` → Developer mode → **Load unpacked** → `dist/`.
   Chrome: `chrome://extensions` → Developer mode → **Load unpacked** →
   `dist-chrome/`. Firefox: `about:debugging#/runtime/this-firefox` →
   **Load Temporary Add-on…** → `dist-firefox/manifest.json` (temporary
   add-ons unload when Firefox quits; the AMO-signed store build is the
   persistent path).
3. Visit `https://www.faceit.com/` or `https://faceit.com/`.
4. Open the extension popup to change rail enabled, edge hint shown, and delay before closing.

Unpacked installs never auto-update in any browser — rebuild and reload.
The self-hosted builds (`dist-chrome-selfhosted/` CRX3 package,
AMO-signed Firefox `.xpi`) are the ones wired to the Pages update
manifests in `updates/`; see `docs/updates.md` for the honest fine print.

The content script discovers the sidebar via `aside[data-slot="sidebar"]`, tags its wrapper/shell
with extension-owned attributes, and rewrites the app-shell grid so content keeps the full width
while the sidebar sits off-canvas until hovered/focused. When disabled it untags the wrapper/shell
(restoring their original attribute values), removes the hint and listeners, and sets the root
attributes to `off` - the root attributes and width variable themselves stay on `<html>`, set to
off/width, which is what returns FACEIT to its shipped layout. The shared contract lives in
`src/shared/rail.ts`.

## Settings

One object is stored under `settings` in `chrome.storage.sync`:

```ts
{
  version: 2,
  enabled: boolean,
  hint: boolean,
  hideDelay: number, // milliseconds, clamped to 0..2000
  side: "left" | "right", // edge the rail slides from; v1 payloads migrate to "left"
}
```

Stored values are validated on read. Legacy or malformed payloads fall back per field; ordered
migrations can be registered in `src/shared/settings.ts`. `hideDelay` is used by the rail engine as
the delay before closing after the pointer/focus leaves. The old `railWidth` field is intentionally
not kept; the revealed width is measured from FACEIT's sidebar (fallback 224px).

## Internationalization

Popup messages are complete in English (`en`) and Russian (`ru`); locale is selected from the
browser language. Extension listing name/description have Chrome `_locales/en` and `_locales/ru`
messages, with `default_locale: "en"`.

## Layout

```text
src/content/       MV3 content script + separate content CSS
src/popup/         React popup, settings controls, i18n
src/shared/        settings schema + rail contracts
src/styles/        shared design tokens
scripts/           build, generated icons, packaging
tests/             vitest + testing-library tests; test-only Chrome mocks
docs/              architecture, build, privacy, design
```

See `docs/architecture.md`, `docs/build.md`, `docs/privacy.md`, `docs/design.md`, `docs/store.md`, `docs/updates.md`, and `AGENTS.md`.
