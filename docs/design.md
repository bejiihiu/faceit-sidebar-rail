# Design

## Direction

The current design direction is a quiet dark utility popup for FACEIT, not a landing page. FACEIT
keeps full width; the extension should disappear when disabled and add only a small hover-revealed
sidebar + thin edge hint when enabled. The measured FACEIT Season 10 language is neutral dark gray,
system sans typography, 8px control radius, and a single orange accent. The popup stays disciplined:
near-black surfaces, hairline borders, one accent, sentence-case copy, no gradients, no glows, no
emoji, no external fonts, and no invented content.

### Tokens

`src/styles/tokens.css` is shared. Surfaces use `#131313`, `#1b1b1b`, `#222222`; borders use
`#2b2b2b`, `#3a3a3a`; text uses `#ededed`, muted `#9d9d9d`, inverse `#131313`. FACEIT orange accent
is `#ff5b00`, hover `#ff7433`, wash `rgba(255, 91, 0, 0.14)`, and errors use `#ff6b6b`. Radii are
`6px`, `10px`, `14px`; motion is short `180ms` color / border / opacity / transform transitions with
`prefers-reduced-motion` support. Spacing uses the 4px Tailwind scale. Fonts are system stacks only.

Tailwind v4 `@theme inline` maps semantic tokens including `surface`, `surface-raised`,
`surface-hover`, `line`, `line-strong`, `ink`, `ink-muted`, `ink-inverse`, `accent`, `accent-hover`,
`accent-wash`, `danger`, radii, `font-sans`, `font-mono`, and `ease-rail`. Content CSS cannot
load `tokens.css` (a separate Tailwind-free file), so it mirrors token values
as `var(--rail-*, fallback)` fallbacks - e.g. the wrapper z-index mirrors `--rail-z: 990`. The
revealed rail width travels as `--faceit-rail-width`, measured
from the real sidebar by the engine with a `224px` fallback.

## Popup

Popup is a single-column 668px target layout (width = height x 1.4 at the natural
size, measured 668x477) with a hard 668px minimum so pinned panels keep the full
width, plus stacked rows under 300px and a stacked header under 260px for narrow
pinned panels,
with 16px page padding, 12px section spacing, and 4px-grid internals. Labels, helper text, values,
and unit suffixes truncate or wrap without horizontal overflow. Browser `color-scheme` is dark and
`document.documentElement.lang` follows English / Russian locale detection. All interface copy uses
`t()` with matching `en` + `ru`; extension listing strings are localized separately in `_locales`.

### Components

- `Switch`: native checkbox styled as a 44px hit-area toggle; Space keyboard support; visible
  `:focus-visible`; hover, checked, disabled; `aria-label`; `aria-describedby`. The track and thumb
  are paint only (`pointer-events: none` on both; the parent alone is not enough because a child's
  default `auto` wins): the absolutely-positioned input covers the whole 44px box on top of them.
  Before this, the positioned track/thumb painted above the input and swallowed clicks over the
  visible track, leaving only ~10px invisible strips above and below it live — the "click slightly
  below the switch" bug. The segmented label text follows the same rule (its radio covers the
  option invisibly); the number field's unit suffix already opted out the same way.
- `NumberField`: native `role="spinbutton"`, `type="number"`, `inputMode="numeric"`, `aria-label`,
  range metadata, `aria-valuetext`, unit suffix, `aria-invalid`, `aria-errormessage`, `aria-describedby`;
  `autoComplete="off"`. It preserves raw empty / in-progress drafts, shows out-of-range + invalid
  error affordance, restores persisted value on empty blur, commits in-range values, clamps numeric
  out-of-range values to `0..2000`, normalizes integers, applies `step=50`, supports ArrowUp /
  ArrowDown +50 / -50 clamped adjustment, Enter commit, and blur restore. Final persistence is
  re-clamped by shared `coerceSettings`.
- `SegmentedControl`: native radio inputs in wrapping labels inside a `role="radiogroup"`; checked
  option carries the accent fill, `:focus-visible` outlines the label text, disabled options keep
  their persisted selection readable.
- `Card`: quiet raised section surface; `SectionTitle` names the section.
- `Header`: packaged extension icon, product title, one-line subtitle, and real `version` from
  `chrome.runtime.getManifest()`.
- `Footer`: **Reset to defaults** (flex-1), which calls shared `updateSettings` with
  `DEFAULT_SETTINGS` minus `version`; shared runtime stamps `version`. Next to it, a 44px
  icon-only GitHub link (octocat from Simple Icons, `target="_blank"`,
  `rel="noreferrer noopener"`, localized `aria-label`) to the public repository; under 300px the
  footer stacks so the link goes full-width instead of squeezing the reset label. No
  report-issue, packaged-docs, options-page, or placeholder links.
- `Icon`: small inline SVG, `aria-hidden`, no emoji; extension-listing art is generated PNG.

### Sections and state

- **Sidebar**: master `enabled`; `side`, a Left/Right segmented radio group (native radios, one tab
  stop, arrow-key movement, `radiogroup` labelled by the field label, described by its helper text
  plus the disabled note while master-off); `hideDelay`, integer milliseconds `0..2000`, default `250`.
- **Hint**: `hint`, edge hint on/off.

When `enabled=false`, `side` + `hint` + `hideDelay` render disabled but readable; persisted values remain
visible; shown copy says to turn on the rail. `hint`, `hideDelay`, and restoring `enabled` never
invent extra settings. Honest `role="alert"` error region reports shared `chrome.storage.sync` read /
write failure. There is no fake success state.

### Contrast

Contrast is computed numerically from token sRGB hex values with WCAG relative luminance; ratios are
measured against shipped token pairs, not inferred. WCAG AA text needs `4.5:1`; non-text UI + focus
needs `3:1`. `tests/design-tokens.test.ts` recomputes these checks. Verified ratios include:

| Pair                                          |   Ratio |
| --------------------------------------------- | ------: |
| `#ededed` on `#131313`                        | 15.87:1 |
| `#ededed` on `#1b1b1b`                        | 14.71:1 |
| `#9d9d9d` on `#131313`                        |  6.85:1 |
| `#9d9d9d` on `#1b1b1b`                        |  6.35:1 |
| `#9d9d9d` on `#222222`                        |  5.87:1 |
| `#ff5b00` on `#131313`                        |  5.97:1 |
| `#ff5b00` on `#1b1b1b`                        |  5.54:1 |
| `#131313` on `#ff5b00`                        |  5.97:1 |
| `#131313` on `#ff7433`                        |  6.90:1 |
| `#ff6b6b` on `#1b1b1b`                        |  6.21:1 |
| disabled `#9d9d9d` on `#131313`               |  6.85:1 |
| switch checked `#131313` thumb on `#ff5b00`   |  5.97:1 |
| switch unchecked `#9d9d9d` thumb on `#222222` |  5.87:1 |

### Screenshot verification

Built `dist/` popup is rendered in a temporary page outside the repository with a test-only
`chrome.storage` + `chrome.runtime` shim. Captures cover English, Russian, master-disabled, and error
states; 320px / 360px / 300px widths; console errors; keyboard; truncation; generated icons and popup
preview. Chrome-extension origin packaging and real browser extension loading are not claimed here;
the page uses the real built popup JS + CSS with a test shim. No screenshot artifacts are committed.

## Content surfaces

Content CSS contains no Tailwind output. The shipped rail stylesheet is gated on
`html[data-faceit-rail="on"]` and keys off the engine-tagged `data-faceit-rail-shell` /
`data-faceit-rail-wrapper` / `data-faceit-rail-open` attributes: the shell grid collapses its
first track to `0` so `main` keeps full width, and the wrapper becomes a fixed off-canvas overlay
(`translateX(-100%)` closed, `translateX(0)` open, `width: var(--faceit-rail-width, 224px)`,
z-index 990 via `var(--rail-z, 990)`, below FACEIT's dialog layer `999`). Root
`data-faceit-rail="off"` returns FACEIT to its shipped layout; disabling also untags the
wrapper/shell while the root attributes and width variable stay on `<html>` set to off/width.
`data-faceit-rail-side` selects the anchored edge: the wrapper fixes to the right with
`translateX(100%)` closed under `side="right"` (shell grid collapse is unchanged - the sidebar
track stays first), the hint pill mirrors to that edge, and the portaled friends tray
(`[data-dialog-type="TRAY"]`, anchored to `main`'s edge) is offset by the rail width so the
collapsed shell does not drag it over the rail in either mode.
The hint is a shadow-DOM host (z-index 989, 8x56 hit area around a 4x48 pill) containing a real
`<button>` with a localized aria-label and `aria-expanded`, rendered only when enabled + hint +
sidebar exist, and removed otherwise; clicking it opens the rail (the button toggles when reached
by keyboard, since the open wrapper covers the host for pointer users). On touch-primary devices
the rail closes by tapping outside it or pressing Escape from inside. The sidebar
element itself always stays in the DOM; only extension-owned attributes are rewritten, and the
engine restores their original values on teardown.

## Motion

Popup uses short transform + color transitions on interactive controls; no decorative animation;
reduced-motion disables transitions. The rail itself slides with a short transform transition
(180ms, not width/layout animation) between closed `translateX(-100%)` and open `translateX(0)`,
honors `prefers-reduced-motion` (transition removed) and `hideDelay` (close timer re-checked
against the pointer/focus inside-union at fire time).

## Icons

`scripts/generate-icons.mjs` generates committed 16/32/48/128 PNGs locally with no dependencies.
Artwork is a dark rounded square (`#131313`) with a FACEIT-orange (`#ff5b00`) left rail and orange
chevron suggesting reveal; 4x supersampling keeps small sizes crisp. No text, FACEIT-logo copying,
detailed sidebar screenshot, or generated noise. Scripts verify PNG signature + dimensions; tests
verify chunks, CRC, decompressed scanlines, real orange + dark + transparent pixels. Build sanity
checks PNG output. No light/dark icon variants are claimed.
