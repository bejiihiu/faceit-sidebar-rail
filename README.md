# FACEIT Sidebar Rail

[![Release](https://img.shields.io/github/v/release/bejiihiu/faceit-sidebar-rail)](https://github.com/bejiihiu/faceit-sidebar-rail/releases/latest)
[![Release workflow](https://github.com/bejiihiu/faceit-sidebar-rail/actions/workflows/release.yml/badge.svg)](https://github.com/bejiihiu/faceit-sidebar-rail/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/github/license/bejiihiu/faceit-sidebar-rail)](LICENSE)

**FACEIT full width. Sidebar on hover.**

FACEIT takes 224px of your screen for its sidebar on every page. Sidebar
Rail gives that space back: the page always uses the full window width,
and the sidebar slides in over the content when you point at the screen
edge (left by default, right if you prefer), then slides away when you
leave. No data leaves your browser — the only permission is `storage`,
used for your settings.

## Install

- **Microsoft Edge:** [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/faceit-%D0%B1%D0%BE%D0%BA%D0%BE%D0%B2%D0%B0%D1%8F-%D0%BF%D0%B0%D0%BD%D0%B5%D0%BB%D1%8C/lemkaplmjfgklcfifagjgondhfhljemp)
- **Firefox:** [Firefox Add-ons (AMO)](https://addons.mozilla.org/ru/firefox/addon/faceit-sidebar-rail/)
- **Chrome:** manual install from the [latest GitHub release](https://github.com/bejiihiu/faceit-sidebar-rail/releases/latest) zip (unzip → `chrome://extensions` → Developer mode → Load unpacked). Updates are manual for unpacked installs; we deliberately do not use the Chrome Web Store.

Store installs update automatically after each certified release. The Chrome unpacked install above is the exception: update it manually by downloading the new zip.

## Usage

1. Open [faceit.com](https://www.faceit.com/).
2. Move the mouse to the left (or right) edge of the window — the sidebar
   slides in. Move away and it slides back after the configured delay.
3. Click the toolbar icon to change settings: rail on/off, side
   (left/right), edge hint handle, open delay (0–1000 ms), and close
   delay (0–2000 ms).
4. Keyboard: Tab into the sidebar opens it, Escape closes it.
   Touch: tap outside closes it.

## Privacy

No data collection, no network calls, no remote code. Only the
`storage` permission, used for your three settings. Details:
[`docs/privacy.md`](docs/privacy.md).

## For developers

Requirements: Node 24 + npm 11. Everything else — build commands,
per-browser targets, release automation, architecture — lives in docs:

- [`docs/build.md`](docs/build.md) — build, packaging, commands
- [`docs/automation.md`](docs/automation.md) — tag-triggered store publishing
- [`docs/updates.md`](docs/updates.md) — how auto-updates work per channel
- [`docs/architecture.md`](docs/architecture.md) — how the rail engine works
- [`docs/listing.md`](docs/listing.md) — store listing copy (EN/RU)
- [`AGENTS.md`](AGENTS.md) — repository rules for contributors/agents

## License

[MIT](LICENSE)
