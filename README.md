# FACEIT Sidebar Rail

An Edge-first Manifest V3 extension foundation for turning FACEIT's left sidebar into a hover-revealed
overlay rail. The page keeps its full width. The rail engine itself is intentionally left as a clean
contract for a later agent; this repository currently provides the extension pipeline, shared settings,
content-script wiring, React popup, i18n shell, icons, tests, packaging, and documentation.

## Requirements

- Node 24
- npm 11
- Microsoft Edge or another Chromium browser for local loading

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
- `npm run package` builds and creates `release/faceit-sidebar-rail-<version>.zip`.
- `npm run icons` regenerates the committed 16/32/48/128 PNG icons from `scripts/generate-icons.mjs`.

## Try it in Edge

1. Run `npm run build`.
2. Open `edge://extensions`.
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select `dist/`.
5. Visit `https://www.faceit.com/` or `https://faceit.com/`.
6. Open the extension popup to change rail enabled, edge hint shown, and delay before closing.

The current content script only applies extension-owned root attributes and CSS custom properties; it
does not remove or rewrite FACEIT's DOM. The hover engine consumes the contract in
`src/shared/rail.ts`.

## Settings

One object is stored under `settings` in `chrome.storage.sync`:

```ts
{
  version: 1,
  enabled: boolean,
  hint: boolean,
  hideDelay: number, // milliseconds, clamped to 0..2000
}
```

Stored values are validated on read. Legacy or malformed payloads fall back per field; ordered
migrations can be registered in `src/shared/settings.ts`. `hideDelay` is used by the upcoming rail
engine. The old `railWidth` field is intentionally not kept.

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

See `docs/architecture.md`, `docs/build.md`, `docs/privacy.md`, `docs/design.md`, and `AGENTS.md`.
