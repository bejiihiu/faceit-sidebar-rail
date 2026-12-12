# Build and packaging

## Requirements

Node 24 + npm 11. No external assets, shell `zip`, platform-specific tools, or network fonts are
needed. Dependencies are installed with `npm ci`; the scaffold currently relies on the committed
`package-lock.json`.

## Commands

```sh
npm run build       # clean + emit dist/ (edge, the default target)
npm run typecheck   # tsc --noEmit
npm run lint        # strict type-aware ESLint
npm test            # vitest run
npm run package     # npm run build, then dist/ -> release/*.zip (edge)
```

Per-browser targets (`node scripts/build.mjs --target <name>`, default
`edge`):

| Target | Output dir | Package script | Archives in `release/` |
| --- | --- | --- | --- |
| `edge` | `dist/` | `npm run package:edge` | `faceit-sidebar-rail-<v>.zip` (legacy plain name, unchanged) + identical `-edge.zip` |
| `chrome` | `dist-chrome/` | `npm run package:chrome` | `-chrome.zip` |
| `firefox` | `dist-firefox/` | `npm run package:firefox` | `-firefox.zip` + `-firefox.xpi` (identical bytes) |
| `chrome-selfhosted` | `dist-chrome-selfhosted/` | `npm run package:chrome-selfhosted` | `-chrome-selfhosted.zip` + `-chrome.crx` (CRX3, signed) + `updates/chrome/updates.xml` |
| `firefox-selfhosted` | `dist-firefox-selfhosted/` | `npm run package:firefox-selfhosted` | `-firefox-selfhosted.zip` + `.xpi` + `updates/firefox/update.json` |

`npm run package:all` builds and packages every target. Per-target
commands: `npm run build:chrome`, `build:firefox`, `build:chrome-selfhosted`,
`build:firefox-selfhosted` (and `build:edge`). Plain `npm run build` /
`npm run package` still mean edge and the plain zip name. All `dist-*/`
dirs are gitignored. Release flow and update channels: `docs/updates.md`.

`npm run package` does not shell out. It reads every file in `dist/`, writes a cross-platform ZIP in
Node, uses forward-slash entry names, stores entries uncompressed with UTF-8 names + CRC32 checks,
then re-reads the emitted ZIP to verify local/central records, data CRCs, no duplicates, no unsafe
names, and an exact match with files on disk. Stored (not deflated) ZIP entries are valid; Edge can
unzip them. Release archive name:
`release/faceit-sidebar-rail-<version>.zip`, where `<version>` comes from `package.json`
(currently `1.1.0`; other targets add a `-chrome` / `-firefox*` suffix,
see the target table above). Store-ready means valid
unpacked + zipped extension structure, not a claim that browser-store review or privacy-policy review
has happened.

## Two Vite builds

1. **Popup** (`vite.popup.config.ts`): root `src/popup`, input `popup.html`, React + Tailwind,
   `public/` copied, `emptyOutDir: true`, output `dist/`, target `chrome120`.
2. **Content** (`vite.content.config.ts`): entry `src/content/index.ts`, `formats: ['iife']`,
   `cssFileName: 'content'`, `fileName: content.js`, `emptyOutDir: false`, output `dist/`, target
   `chrome120`, CSS imported by JS. Content does **not** include Tailwind. It runs second so it cannot
   wipe popup output; popup runs first so it can clear `dist/`. For non-default
targets `scripts/build.mjs` overrides `outDir` per Vite invocation (popup
still owns the clean, content still must not wipe), so the same two configs
feed every `dist-<target>/`.
3. **MV3 extras** (`scripts/build.mjs`): emit `manifest.json`; copy `_locales`; copy `public/icons`;
   then sanity-check every `content_scripts[].css` + `.js`, `action.default_popup`, `icons`, optional
   `action.default_icon`, `options_page`, `background.service_worker`, `default_locale` + `ru`, local
   `__MSG_extensionName__` / `__MSG_extensionDescription__`, PNG signatures and
   dimensions, per-target manifest discipline (no `update_url` on store
   builds, exact Pages URLs on self-hosted builds, no chrome-only keys in
   Firefox manifests), content CSS free of Tailwind markers, relative-only
   popup asset refs, and safe paths inside the target dir. Required icon
   sizes are 16, 32, 48, 128. Content `js` is checked not to start with ESM
   `import` / `export`.

## Manifest

Manifest V3, version from `package.json`, name + description from `_locales`, `default_locale: en`,
`permissions: ["storage"]`, `action.default_popup: popup.html`, matching
`https://www.faceit.com/*` + `https://faceit.com/*`, `run_at: document_start`, `css: ["content.css"]`,
`js: ["content.js"]`, and `icons` at `icons/icon-16.png`, `icons/icon-32.png`, `icons/icon-48.png`,
`icons/icon-128.png`. `_locales/ru` + `_locales/en` contain extension listing translations. There is
no service worker, remotely hosted code, extra permission, keyboard command, or remote font.
Per-target additions (all in `scripts/targets.mjs` / `scripts/build.mjs`):
Chromium targets get `minimum_chrome_version: "120"` (matches the Vite
`chrome120` target); `chrome-selfhosted` adds the top-level Pages
`update_url`. Firefox targets get
`browser_specific_settings.gecko` with the stable id
`faceit-sidebar-rail@bejiihiu.github.io`, `strict_min_version: "140.0"`
(140 is where `data_collection_permissions` landed), Android floor
`142.0`, and `data_collection_permissions: {"required": ["none"]}` — new
AMO submissions must declare data collection since 2025-11-03, and this
extension collects none; `firefox-selfhosted` adds `gecko.update_url`.
No target ships a manifest `key`: for the packed CRX the extension id
comes from the signing proof (see `docs/updates.md`).

## Generated icons

`scripts/generate-icons.mjs` uses only `node:zlib`, `Buffer`, and filesystem APIs to render + encode
real RGBA PNGs in `public/icons`. `crc32` is exported by `node:zlib`. The script verifies PNG
signature + dimensions. Regenerate with `npm run icons`; generated icons are committed. The artwork
is a transparent rounded dark tile with an orange rail stripe; no third-party artwork is used.

## Load unpacked in Edge

1. `npm run build`.
2. `edge://extensions`.
3. Developer mode.
4. Load unpacked → repository `dist/`.
5. Reload extension after rebuilding. Content scripts need a FACEIT tab reload.

For zipped submission, use `npm run package`, unzip `release/faceit-sidebar-rail-<version>.zip`, or
submit the verified zip according to browser-store requirements; **Load unpacked** always points at a
folder, not the zip.

## CI release workflow

`.github/workflows/release.yml` is the tag-triggered release pipeline
(full contract, GitHub Secrets inventory, and triage in `docs/automation.md`).
The gate job is the only builder: checkout at the tag, verify the tag
matches `package.json`, `npm ci`, typecheck, lint, `npm test`, then
explicit per-target packaging (`package:edge`, `package:chrome`,
`package:firefox`, `package:firefox-selfhosted`) — never `package:all`
blindly, because `package:chrome-selfhosted` must run only when the
`CRX_PRIVATE_PEM` GitHub Secrets entry is present (its key file is written
under `release/keys/`, deleted after packaging, and excluded from the
uploaded artifact). Publish jobs download that artifact and call the
scripts under `scripts/publish/`; no build logic lives in workflow
shell steps.

## Troubleshooting

- **Missing `content.css`.** Content CSS is emitted only because `src/content/index.ts` imports
  `./content.css`. Keep that import and `cssFileName: 'content'`.
- **Popup disappears after content build.** Content `emptyOutDir` must remain `false`; popup must run
  first.
- **Content is module syntax.** Content uses Vite lib mode `iife`, not `es`.
- **Manifest check failed.** Rebuild; inspect `dist/`; every referenced path must exist relative to
  `dist/`. No leading `/` or `chrome-extension://` references are allowed in generated outputs.
- **Edge load unpacked failed.** Check `manifest.json`, `_locales`, icon PNGs, and that `dist/`, not
  `release/`, was selected.
