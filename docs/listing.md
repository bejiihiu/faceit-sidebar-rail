# Store listing copy

Canonical listing texts for the browser stores. The English block below is
the exact Markdown put into the Firefox AMO product-page description
(AMO renders a limited Markdown subset there).

## English (Markdown, for AMO)

### FACEIT Sidebar Rail

**FACEIT full width. Sidebar on hover.**

FACEIT takes 224px of your screen for its sidebar on every page. Sidebar
Rail gives that space back:

- Page content always uses the **full window width**
- The sidebar slides in over the page when you move the mouse to the
  **left edge** (or onto the thin orange handle), then slides away when
  you leave
- Open FACEIT dialogs and notifications keep the sidebar open where they
  belong — on top

Tune it from the toolbar popup:

- Turn the rail on or off
- Show or hide the edge hint handle
- Set how long the sidebar stays open after the pointer leaves
  (0–2000 ms)

Built for real use:

- Keyboard navigation (Tab into the sidebar; Escape closes it)
- Touch (tap outside to close)
- `prefers-reduced-motion` respected
- Survives FACEIT's single-page navigation and UI updates
- **No data collection, no network calls, no remote code** — the only
  permission is `storage`, used for your three settings

Source code and build instructions:
<https://github.com/bejiihiu/faceit-sidebar-rail>

## Русский

### FACEIT: боковая панель

**FACEIT на всю ширину. Боковая панель — по наведению.**

Сайдбар FACEIT занимает 224px экрана на каждой странице. Sidebar Rail
возвращает это место контенту:

- Страница всегда на всю ширину окна
- Боковая панель выезжает поверх страницы, когда вы подводите мышь к
  левому краю (или к тонкой оранжевой ручке), и уезжает обратно, когда
  вы уводите курсор
- Открытые диалоги и уведомления FACEIT рендерятся поверх панели

Настройки — в попапе на панели инструментов:

- Включение и выключение рельсы
- Ручка-подсказка у левого края
- Задержка закрытия после ухода курсора (0–2000 мс)

Поддерживаются клавиатурная навигация, сенсорное управление, режим
уменьшенного движения и навигация FACEIT без перезагрузки страниц.
Данные не покидают браузер: единственное разрешение — `storage`, оно
нужно только для ваших трёх настроек.

Исходный код и инструкции сборки:
<https://github.com/bejiihiu/faceit-sidebar-rail>
