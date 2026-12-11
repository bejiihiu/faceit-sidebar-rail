# Design

## Direction

The current design direction is a quiet dark utility rail for FACEIT, not a landing page. FACEIT
keeps full width; the extension should disappear when disabled and add only a small hover-revealed
sidebar + thin edge hint when enabled. The overlay uses the shipped opaque sidebar background,
FACEIT's existing border radius, 4px page/shell gaps, and an orange accent for extension-owned
controls. Page content is not re-laid out behind a hidden sidebar in this foundation; final rail CSS
will collapse the existing shell track + reserve no replacement width.

### Tokens

`src/styles/tokens.css` is shared. Existing dark surfaces (`#131313`, `#1b1b1b`, `#222222`), borders,
`#ededed` text, muted `#9d9d9d`, FACEIT orange `#ff5b00`, hover `#ff7433`, wash, radii, duration,
ease, `--rail-width: 224px`, `--rail-gap: 4px`, `--rail-z: 900`, and system fonts are mapped into
Tailwind v4 `@theme inline`. No external fonts or artwork are downloaded. The revealed rail contract
uses `--faceit-rail-width: 224px`, matching current FACEIT sidebar width.

## Popup

Popup is a compact 300–360px form on dark surface with readable 14px controls, 12px descriptions,
visible labels, helper text, keyboard focus ring, checkbox/switch-style native checkboxes, and a
number input clamped to `0..2000`. Required controls are **Rail enabled**, **Edge hint shown**, and
**Delay before closing**. Errors are shown only when reading/writing `chrome.storage.sync` fails.
No fake screenshots, testimonials, emoji, placeholder copy, or decorative gradients are used.

**Implemented:** accessible structure, `aria-describedby`, `role="alert"`, native checkboxes, clamped
numeric input, translated `en` + `ru`, shared tokens, generated icons. **Reserved for later:** full
design-system polish, component refinement, motion design, contrast audit, screenshot review,
Web Interface Guidelines audit, anti-slop audit. No full accessibility claim is made beyond basic
labels/focus structure.

## Content surfaces

Content CSS contains no Tailwind output and no visual hiding yet. It currently adds a real
`prefers-reduced-motion` scaffold rule gated by `[data-faceit-rail="on"]` for sidebar transitions.
Root `data-faceit-rail="off"` must return FACEIT to its shipped layout when rail CSS is added.
Root `data-faceit-rail-hint="on"` should show hint only when `data-faceit-rail="on"`. Overlay z-index
is reserved below FACEIT's dialog layer (`999`), suggested token `--rail-z: 900`. Rail width should
consume `--faceit-rail-width`, not introduce per-size classes. Sidebar remains in DOM.

## Motion

Native checkboxes + color transitions in popup; no decorative animation. Rail team should use
short transform-based slide (not width/layout animation), honor `prefers-reduced-motion`, honor
`hideDelay`, and keep closed-state `translateX` + open-state `translateX(0)`. Current scaffold does
not claim transforms or hover timing are implemented.

## Icons

`scripts/generate-icons.mjs` generates 16/32/48/128 PNGs locally. Small sizes keep a simple rounded
dark tile + orange left stripe; no text or detailed sidebar screenshot that would disappear at 16px.
No light/dark icon variants are claimed.
