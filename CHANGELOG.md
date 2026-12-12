# Changelog

All notable changes to this project are documented here.

## [1.0.0] - 2026-12-12

### Added

- Hover rail engine (`src/content/rail-engine.ts` + `content.css`): stable `data-slot` discovery,
  app-shell grid collapse so content keeps full width, off-canvas sidebar overlay revealed by
  left-edge hover/focus, `hideDelay` close timer, portaled-popup inside-union, shadow-DOM edge
  hint, `MutationObserver` remount handling, reduced-motion and hover-capability gating, clean
  disabled/destroy restore of the shipped FACEIT layout.
- Redesigned React popup: quiet FACEIT-native dark design with `Switch`/`NumberField` components,
  draft-then-clamp hide-delay editing (arrows ±50, Enter/blur commit, inline range errors),
  master-off disabled-but-readable states, reset-to-defaults, real manifest version + packaged
  icon in the header.
- Shared single-source integer clamp (`src/shared/clamp.ts`) used by settings coercion, the popup
  number field, and the rail engine.
- Reliability hardening: `coerceSettings`/`migrateSettings` never throw on hostile inputs
  (including throwing/revoked proxies); `updateSettings` serializes read-modify-write so
  concurrent disjoint patches merge; `detectLocale` tolerates missing/non-string values;
  content init subscribes before reading and ignores stale initial reads; popup renders safely
  without `chrome.runtime` (guarded version + relative icon fallback).

### Changed

- Version bump `0.1.0` -> `1.0.0`; `package.json` remains the single version source for the
  emitted manifest. `.gitignore` now also covers `*.key`, `*.p12`, `*.pfx`, `*.crt`.
- Chrome API surface is still permission-minimal: `storage` permission only, plus the two
  read-only `chrome.runtime.getManifest` / `chrome.runtime.getURL` helpers in the popup header.

## [0.1.0] - 2026-12-11

### Added

- Manifest V3 Edge extension foundation for FACEIT full-width hover-rail groundwork.
- Two-pass Vite build: classic IIFE content script + content CSS, React popup, Tailwind v4 tokens.
- MV3 manifest emission, `storage` permission, FACEIT match patterns, `document_start`, localized
  extension name/description (`en`, `ru`), generated 16/32/48/128 PNG icons.
- Shared `chrome.storage.sync` settings schema: `version`, `enabled`, `hint`, `hideDelay`; runtime
  validation, per-field fallback, `0..2000` delay clamping, update merging, change subscription,
  migration scaffold. Legacy `railWidth` is not retained.
- Content-script root `data-faceit-rail`, `data-faceit-rail-hint`, `--faceit-rail-width`, settings
  initialization + live updates, minimal reduced-motion content scaffold, clean rail contract for
  later hover-engine work.
- React popup settings controls for `enabled`, `hint`, `hideDelay`, accessible labels/help/error,
  English + Russian UI.
- vitest tests for settings coercion/migration/persistence, content wiring, popup rendering +
  interactions, i18n completeness.
- Build verification, strict typecheck/lint setup, CSP-safe local assets, package build.
- Cross-platform Node ZIP packaging to `release/faceit-sidebar-rail-<version>.zip` with verified
  entries, CRC32, safe names, complete `dist/` contents.
- `docs/architecture.md`, `docs/build.md`, `docs/privacy.md`, `docs/design.md`, `README`,
  `AGENTS.md`, MIT `LICENSE`.

### Out of scope

- Hover state machine, sidebar transforms, hint rendering, FACEIT shell layout changes, portaled
  popup handling, observer, and full live FACEIT verification are intentionally reserved for later
  agents.
