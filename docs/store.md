# Store listing pack

Everything needed to submit the extension to Microsoft Edge Add-ons, the
Chrome Web Store, and AMO (Firefox). Packages are produced per target
(`npm run package:edge|chrome|firefox`, or `npm run package:all`):
`release/faceit-sidebar-rail-<version>.zip` (edge, legacy plain name) plus
an identical `-edge.zip`, `-chrome.zip`, and `-firefox.zip` (with a
byte-identical `-firefox.xpi` for the same build), manifest at the zip root.
Update behaviour per channel: `docs/updates.md`. Store builds carry no
`update_url`; each store auto-updates its install after certification.

## Listing copy

### English

- Name: `FACEIT Sidebar Rail`
- Summary: `Keep FACEIT full width and reveal the sidebar from the left edge.`
- Description:

  FACEIT takes 224px of your screen for its sidebar on every page. Sidebar Rail
  gives that space back: page content always uses the full window width, and
  the FACEIT sidebar slides in over the page when you move the mouse to the
  left edge (or onto the thin orange handle), then slides away when you leave.
  Tune it from the toolbar popup: turn the rail on/off, show or hide the edge
  handle, and set how long the sidebar stays open after the pointer leaves.
  Open FACEIT dialogs and notifications keep the sidebar open. Works with
  keyboard navigation, touch (tap outside or Escape to close), reduced-motion
  settings, and FACEIT's single-page navigation. No data leaves your browser:
  the only permission is `storage`, used for your three settings.

### Русский

- Название: `FACEIT: боковая панель`
- Краткое описание: `FACEIT на всю ширину; боковая панель появляется у левого края.`
- Описание:

  Сайдбар FACEIT занимает 224px экрана на каждой странице. Sidebar Rail
  возвращает это место контенту: страница всегда на всю ширину окна, а
  боковая панель выезжает поверх страницы, когда вы подводите мышь к левому
  краю (или к тонкой оранжевой ручке), и уезжает обратно, когда вы уводите
  курсор. Настройки — в попапе на панели инструментов: включение рельсы,
  ручка у края и задержка закрытия. Открытые диалоги и уведомления FACEIT не
  дадут панели закрыться раньше времени. Поддерживаются клавиатурная
  навигация, сенсорное управление (тап снаружи или Escape — закрыть),
  режим уменьшенного движения и навигация FACEIT без перезагрузки страниц.
  Данные не покидают браузер: единственное разрешение — `storage`, оно нужно
  только для ваших трёх настроек.

## Submission answers (same for both stores)

- Category: Personalization (Edge) / Accessibility or Productivity (Chrome —
  pick Accessibility if offered, otherwise Productivity).
- Single purpose: make FACEIT's sidebar a hover-revealed overlay so page
  content keeps the full window width.
- Permission justification:
  - `storage` — persists the three user settings (`enabled`, `hint`,
    `hideDelay`) and nothing else, via `chrome.storage.sync`.
  - No host permissions are requested. The content script runs only on
    `https://www.faceit.com/*` and `https://faceit.com/*`, which is the whole
    surface the extension modifies.
  - `chrome.runtime.getManifest()` / `getURL()` are used read-only in the
    popup to show the packaged version and icon. They need no permission.
- Data use: no collection, no analytics, no network calls, no remote code,
  no remote fonts or images. Settings never leave the browser except through
  the browser's own sync transport, controlled by the user's browser profile.
- Firefox/AMO answers: the Firefox manifest declares
  `data_collection_permissions: {"required": ["none"]}` under
  `browser_specific_settings.gecko` (new AMO submissions must declare data
  practices since 2025-11-03; this extension collects none, matching the
  answers above), a stable gecko id
  `faceit-sidebar-rail@bejiihiu.github.io`, and
  `strict_min_version: "140.0"` (140 is the first Firefox with the
  data-collection declaration; Android floor 142.0). The same
  single-purpose and `storage`-only justification applies.
- Privacy policy: the `docs/privacy.md` summary in this repository is the
  short form. If a store form demands a URL, publish this repository first
  and link the rendered `docs/privacy.md` page (or enable GitHub Pages and
  link it). Note GitHub Pages branch publishing serves the repo root or
  `/docs` only — see `docs/updates.md` for the exact enable command.
- Test instructions for reviewers: install the package, open
  `https://www.faceit.com` while logged in, move the mouse to the left edge
  of the window — the sidebar slides in over the content; move away — it
  slides back. Click the toolbar icon to toggle the rail, the edge handle,
  and the close delay. Pages without the sidebar (for example the store page
  while logged out) are untouched.

## Screenshots to upload

Take these from a real, logged-in FACEIT session after loading the unpacked
`dist/` (or from the release zip):

1. Matchmaking with the rail open over the content (1280x800 or larger).
2. Matchmaking full-width with the rail closed and the edge handle visible.
3. Toolbar popup in English.
4. Toolbar popup in Russian (optional second locale set).

## Submission steps

### Microsoft Edge Add-ons

1. Sign in at the Partner Center (https://partner.microsoft.com/dashboard)
   with the Microsoft account that will own the listing.
2. Apps and games → New extension → upload
   `release/faceit-sidebar-rail-<version>.zip`.
3. Fill properties from the copy above, attach screenshots, set visibility
   to Public, submit for certification.

### Chrome Web Store

1. Register a developer account in the Chrome Web Store Developer Dashboard
   (one-time fee, paid by the account holder).
2. New item → upload `release/faceit-sidebar-rail-<version>-chrome.zip` → fill
   the listing from the copy above → privacy practices section uses the
   answers above → submit for review.

### AMO (Firefox)

1. Sign in at addons.mozilla.org with the Mozilla account that will own the
   listing; set a developer display name if prompted.
2. Submit a new add-on → upload
   `release/faceit-sidebar-rail-<version>-firefox.zip` (the `.xpi` twin is
   the same bytes) → pick the listing category and answers above, including
   the data-collection declaration (`required: ["none"]` in the manifest —
   AMO surfaces exactly that to users) → submit for review.
3. The gecko id in the manifest is load-bearing: keep it stable forever.
   Changing it later reads as a different add-on and strands existing users.
   Validated builds keep `strict_min_version` at 140.0 (see above) — raising
   it silently stops updates for older Firefox users.

Self-hosted channels (Firefox `update.json`, Chrome `.crx`) are not store
submissions; they are documented separately in `docs/updates.md`, including
the AMO-signing step self-hosted Firefox still needs.
