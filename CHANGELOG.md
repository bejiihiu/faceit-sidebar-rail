# Changelog

All notable changes to this project are documented here.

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
