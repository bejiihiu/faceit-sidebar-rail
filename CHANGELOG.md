# Changelog

All notable changes to this project are documented here.

## [1.3.0] - 2026-12-16

### Added

- Open delay setting (schema v3): choose how long the pointer must stay
  at the edge before the rail opens (0–1000 ms, 0 opens instantly).
  Existing settings migrate with `openDelay: 0`, so current behaviour is
  unchanged until you opt in.
- Larger touch target for the edge hint on coarse pointers: at least
  44px wide with a transparent hit area around the same visible pill.

## [1.2.2] - 2026-12-13

### Fixed

- Popup switches are clickable on the visible track again: the decorative
  switch track/thumb painted above the hidden checkbox and swallowed
  clicks over the whole visible switch, leaving only thin invisible
  strips above and below it live (the "click slightly below" feel). The
  track, thumb, and segmented label text now opt out of pointer events,
  so the hidden native inputs own their full 44px / option-sized hit
  areas.

### Added

- GitHub repository link in the popup footer: a 44px icon-only button
  next to Reset, opening the public repository in a new tab, with a
  localized aria-label in English and Russian.

## [1.2.1] - 2026-12-13

### Changed

- Automation verification release: identical code to 1.2.0, published end to
  end by the new tag-triggered GitHub Actions workflow (gate build/tests,
  GitHub Release assets, AMO and Edge API uploads, Pages update manifests).

### Added

- Tag-triggered release automation (`.github/workflows/release.yml`):
  pushing `vX.Y.Z` runs a verify/build/package gate, then independent
  jobs publish GitHub Release assets, submit the Firefox ZIP to AMO and
  the Edge ZIP to Edge Add-ons via their APIs, and bot-commit regenerated
  self-hosted update manifests to `main`. Publish logic lives in
  `scripts/publish/` (pure Node, injected fetch for offline tests);
  `docs/automation.md` inventories the required GitHub Secrets and stays
  honest about first-submission limits and the manual Chrome Web Store
  path. Nothing publishes until the owner sets those secrets and tags.
- Sidebar side setting (schema v2): choose the left or right screen edge in the
  popup's Sidebar section. Existing v1 settings migrate to `side: "left"`;
  the edge trigger, hint pill, overlay, and friends tray mirroring follow the
  chosen side, and flipping side while the rail is open closes it cleanly.

### Fixed

- Friends tray no longer sits on top of the rail: the tray is portaled inside
  `main` and anchored to main's edge, so the collapsed shell grid used to
  drag it from beside the sidebar (x=232) over the rail (x=8). The rail
  stylesheet now offsets it beside the rail in both side modes.
- Rail no longer stays open after moving away with focus parked in the
  sidebar (for example on the friends trigger): focus inside a portaled
  popup no longer pins the rail, an open friends tray does not let trigger
  focus block closing, and SPA route changes clear the stale inside state
  from the previous page.

## [1.1.4] - 2026-12-13

### Fixed

- Popup keeps its full 668px width in pinned/sidebar panels too: the fluid
  `max-width: 100%` cap is gone and the shell/root carry a hard 668px minimum,
  so the panel no longer squeezes the layout to host width.

## [1.1.3] - 2026-12-12

### Changed

- Popup target width tuned to 668px so width is 1.4x the natural height
  (measured 668x477); narrow pinned panels keep the stacked layout.

## [1.1.2] - 2026-12-12

### Changed

- Popup target width increased from 320px to 448px (+40%) so helper text and
  long labels fit on single lines at the natural popup size; narrow pinned
  panels keep the stacked layout from 1.1.1.

## [1.1.1] - 2026-12-12

### Fixed

- Popup at narrow widths (pinned/resized panel): setting rows stack vertically
  under 300px and the header under 260px instead of squeezing description text
  letter-by-letter; normal wraps replace anywhere-breaking.
- Long popup button labels (e.g. the Russian reset label) wrap onto multiple
  lines instead of being truncated with an ellipsis.

## [1.1.0] - 2026-12-12

### Added

- Cross-browser build targets: `chrome` (`dist-chrome/`, `-chrome.zip`),
  `firefox` (`dist-firefox/`, `-firefox.zip` + byte-identical `.xpi`),
  `chrome-selfhosted` (`dist-chrome-selfhosted/`, CRX3-signed `.crx`) and
  `firefox-selfhosted` (`dist-firefox-selfhosted/`, `.xpi`), alongside the
  unchanged default edge build (`dist/`, plain
  `faceit-sidebar-rail-<v>.zip` plus an identical `-edge.zip`). New
  `build:*` / `package:*` npm scripts and `package:all`.
- Firefox manifest: stable gecko id
  `faceit-sidebar-rail@bejiihiu.github.io`, `strict_min_version` 140.0
  (142.0 on Android), and
  `data_collection_permissions: {"required": ["none"]}` as current AMO
  requires of new submissions. Chromium manifests gain
  `minimum_chrome_version: "120"`.
- Real self-hosted update system: pure-Node CRX3 packer
  (`scripts/pack-crx.mjs`, RSA PKCS#1 v1.5 + SHA-256 per Chromium's
  creator, key under gitignored `release/keys/`) and update-manifest
  generator (`scripts/generate-updates.mjs`) emitting committed
  `updates/firefox/update.json` and `updates/chrome/updates.xml` for
  GitHub Pages; binaries ship as GitHub Release assets. Store builds
  carry no `update_url`. Honest per-channel matrix in `docs/updates.md`
  (store auto-update, AMO signing for self-hosted Firefox, managed-only
  Chrome self-hosting, key custody, Pages enable command).

### Fixed

- Touch-opened rail now closes: tapping outside a hint-opened (or touch-only) rail
  closes it, and Escape closes it from inside the
  rail/sidebar while a FACEIT dialog is open owns Escape. Leaving the window
  (`pointerleave` / window blur) now schedules the normal hide-delay close.
- Cheaper idle paths: mutation batches with unchanged sidebar/wrapper/shell refs skip the
  computed-style walk and width re-measure, and a closed rail ignores pointer moves away
  from the left edge without scanning open popups.
- Popup initial load no longer clobbers a settings change that arrived while the first
  `getSettings()` was pending (same guard the content script already had).
- The edge hint is now a real keyboard-focusable `<button>` with a localized aria-label
  and `aria-expanded`, in a hit area close to the visible pill.
- Toolbar action now ships `default_icon` and a localized `default_title`.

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
  (including throwing/revoked proxies); `updateSettings` serializes read-modify-write within a
  single extension context (an in-process promise-chain mutex) so concurrent disjoint patches
  from that context merge, while writers in separate contexts can still race last-writer-wins;
  `detectLocale` tolerates missing/non-string values;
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
