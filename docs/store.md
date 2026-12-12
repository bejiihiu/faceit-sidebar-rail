# Store listing pack

Everything needed to submit the extension to Microsoft Edge Add-ons and the
Chrome Web Store. The package itself is produced by `npm run package`
(`release/faceit-sidebar-rail-<version>.zip`, manifest at the zip root).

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
- Privacy policy: the `docs/privacy.md` summary in this repository is the
  short form. If a store form demands a URL, publish this repository first
  and link the rendered `docs/privacy.md` page (or enable GitHub Pages and
  link it).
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
2. New item → upload the same zip → fill the listing from the copy above →
   privacy practices section uses the answers above → submit for review.
