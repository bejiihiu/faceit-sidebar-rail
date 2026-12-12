# Privacy

## Data collected

This extension does not collect, transmit, sell, or share user data. It has no analytics, telemetry,
tracking pixels, advertising, accounts, cookies, remote code, remote fonts, or third-party services.

The only stored values are extension settings in `chrome.storage.sync` under `settings`:

- `version`: schema version;
- `enabled`: whether the rail is enabled;
- `hint`: whether the left-edge hint is shown;
- `hideDelay`: delay before closing in milliseconds.

Defaults are `version: 1`, `enabled: true`, `hint: true`, `hideDelay: 250`. Stored values are
validated; malformed values fall back. No FACEIT profile, match, chat, notification, page text,
search, user, club, or gameplay data is read or saved. The content script inspects DOM structure
only to find the sidebar shell (stable `data-slot` anchors, grid/flex ancestors, open dialog/menu
elements for the inside-union check) and the sidebar's width; it does not read page text, forms,
or account data, and it stores nothing besides the settings above. On matching pages it tags the
wrapper/shell with extension-owned attributes, sets root attributes plus a width custom property
on `<html>`, and may insert one shadow-DOM hint element.

## Firefox declaration and self-hosted updates

The Firefox manifest declares
`browser_specific_settings.gecko.data_collection_permissions` with
`required: ["none"]`, consistent with the section above: nothing is
collected or transmitted. Self-hosted builds (not store builds) add an
update URL that the *browser* fetches from GitHub Pages to learn about
newer versions (`docs/updates.md`); the extension's own code makes no
network requests in any build, and the update check carries no user data.

## Browser sync

`chrome.storage.sync` may synchronize these settings across browser profiles or devices according to
the user's Edge/Chromium and account configuration. That transport and retention are controlled by
the browser, not by this extension. With sync disabled or unavailable, browser storage behavior falls
back according to the browser; no extension-owned server receives settings. Clearing extension
storage or uninstalling the extension removes locally stored extension data according to browser
behavior; synced copies follow the browser provider's sync rules.

## Website boundary

Content scripts are injected only on `https://www.faceit.com/*` and `https://faceit.com/*`. FACEIT
receives whatever it would receive when the user opens its pages. The extension does not augment
network requests, read forms, inspect match data, alter FACEIT account settings, or inject content on
`/store`-specific exceptions; `/store` simply has no sidebar contract to use.

## Permissions

Only `storage` is requested. No host permissions, `activeTab`, `scripting`, `tabs`, `cookies`,
`webRequest`, `nativeMessaging`, or broad `<all_urls>` permission is requested. The popup also
uses the permissionless read-only `chrome.runtime.getManifest()` / `chrome.runtime.getURL()`
helpers to show the packaged version and icon; no other `chrome.*` namespace is used.
Content-script match patterns are not a claim to access unrelated sites.

## Build artifacts

Generated icons are local PNG files. Package output is a local ZIP. No generated artifact contains
user data. Tests use in-memory Chrome storage mocks; those mocks are not shipped in `dist/`.
