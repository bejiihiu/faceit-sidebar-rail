# Updates

One codebase ships five build targets. Which ones update automatically
depends entirely on how the browser got the extension — there is no
in-extension update checker, on purpose (see the last section).

| Channel | Build target | Package | Who updates it |
| --- | --- | --- | --- |
| Microsoft Edge Add-ons (store) | `edge` (default) | `faceit-sidebar-rail-<v>.zip` / `-edge.zip` | Edge, after certification |
| Chrome Web Store (store) | `chrome` | `faceit-sidebar-rail-<v>-chrome.zip` | Chrome, after review |
| AMO (Firefox store) | `firefox` | `faceit-sidebar-rail-<v>-firefox.zip` | Firefox, after review |
| Self-hosted Firefox | `firefox-selfhosted` | `faceit-sidebar-rail-<v>-firefox-selfhosted.xpi` | Firefox, via `update.json` on Pages |
| Self-hosted Chrome/Edge (managed) | `chrome-selfhosted` | `faceit-sidebar-rail-<v>-chrome.crx` | Chrome/Edge, via `updates.xml` on Pages |

Store builds carry **no** `update_url` anywhere in their manifests. The
store is the update channel; adding our own would fight it.

## Store installs (Edge Add-ons / Chrome Web Store / AMO)

Nothing in the extension is involved. The release flow is:

1. Bump the version (`npm version --no-git-tag-version <v>` keeps
   `package.json` and the lockfile in sync; every manifest derives its
   version from `package.json`).
2. Build and package the store targets (`npm run package:all` builds all).
3. Upload each zip to its store listing and publish after review. In CI
   a pushed `vX.Y.Z` tag does this through the store APIs — AMO and Edge
   Add-ons automatically, with the Chrome ZIP published as a GitHub
   Release asset (Chrome Web Store submission stays manual). Setup,
   GitHub Secrets inventory, and per-job triage: `docs/automation.md`. The
   manual upload remains the fallback when CI credentials are absent.
4. Browsers with the store install auto-update on their own schedule once
   the new version is live. Existing users on a browser older than
   `minimum_chrome_version` (Chromium) or the Firefox floor (140.0 desktop /
   142.0 Android) stop receiving updates silently — that is the documented
   browser behaviour, so raise those floors only deliberately (they live in
   `scripts/targets.mjs`).

## Automated releases (GitHub Actions)

`.github/workflows/release.yml` runs only on `v*` tag pushes. Its gate
job verifies tag == `package.json` version, then typecheck/lint/full
tests, then per-target packaging; the publish jobs (GitHub Release
assets, AMO, Edge Add-ons, update-manifest bot-commit to `main`) each
need only that gate, so one store failing cannot cancel the others.
Honest limits, detailed in `docs/automation.md`: the Edge API updates
an already-published Partner Center product (first submission stays
manual), AMO first submission uses the documented create-or-edit
fallback after upload validation, and nothing publishes until the
owner sets the GitHub Secrets named there and pushes a tag.

## Self-hosted Firefox

`dist-firefox-selfhosted/` is the Firefox build plus
`browser_specific_settings.gecko.update_url` pointing at
`https://bejiihiu.github.io/faceit-sidebar-rail/updates/firefox/update.json`.
Firefox periodically fetches that file, compares `version` against the
installed add-on, and downloads `update_link` (GitHub Release asset
`faceit-sidebar-rail-<v>-firefox-selfhosted.xpi`) when newer, subject to
`applications.gecko.strict_min_version`.

What still needs the account holder, honestly:

- **AMO signing is mandatory.** Release Firefox only installs signed
  add-ons. An unsigned `.xpi` from `npm run package:firefox-selfhosted`
  installs only in Developer Edition / Nightly with
  `xpinstall.signatures.required` set to `false`. To ship to regular
  Firefox, sign with your AMO credentials (the account holder creates API
  credentials on AMO; none of this lives in the repo):

  ```sh
  npx web-ext sign --source-dir dist-firefox-selfhosted \
    --api-key <AMO_API_KEY> --api-secret <AMO_API_SECRET> \
    --channel unlisted --artifacts-dir release/signed
  ```

  then publish the signed `.xpi` as the release asset named above
  (rename if `web-ext` appends its own suffix) and re-run
  `node scripts/generate-updates.mjs --channel firefox` so `updates/` in
  git matches the published version.
- **GitHub Pages must be enabled once** (below). Until then the
  `update_url` answers to nobody and self-hosted installs simply stay put.

## Self-hosted Chrome / Edge (managed installs)

`dist-chrome-selfhosted/` carries a top-level
`update_url` → `https://bejiihiu.github.io/faceit-sidebar-rail/updates/chrome/updates.xml`.
Chrome periodically fetches that Omaha-style XML; when `version` is newer
it downloads the `.crx` at `codebase` (GitHub Release asset
`faceit-sidebar-rail-<v>-chrome.crx`), verifies `hash_sha256` when present,
and installs it **only if it is signed with the same key** as the installed
copy. `npm run package:chrome-selfhosted` runs all of this:
build → zip → CRX3 pack → manifest regeneration.

Fine print that matters:

- This channel is for **policy-managed and Linux installs**. Consumer
  Chrome on Windows/macOS does not offer a normal install path for
  non-store `.crx` files; managed fleets use enterprise policy
  (`ExtensionInstallForcelist` with the update URL, or the
  `override_update_url` setting) instead. Edge exposes equivalent managed
  policy. Store builds remain the consumer path everywhere.
- **Unpacked dev installs never auto-update.** Loading `dist/` (or any
  `dist-*/`) via "Load unpacked" and rebuilding is the dev loop; the
  update machinery only exists on packed installs that carry `update_url`.
- The packed extension id comes from the CRX3 signing proof, not from a
  manifest `key` field (`key` only pins the id of an unpacked install, so
  the shipped manifests intentionally have none). `pack-crx` prints the
  derived id; it is also the `appid` written into `updates.xml`.
- **Key custody is on the account holder.** `scripts/pack-crx.mjs` creates
  `release/keys/crx-private.pem` on first use and reuses it after that
  (the whole `release/` tree is gitignored; `*.pem` is too — verify with
  `git check-ignore`). Copy that one file into your usual credential
  vault before deleting any worktree. Losing it means the next CRX gets a
  different extension id and existing installs must be removed and
  reinstalled — there is no recovery path, by design of the format.
  The publisher runs `npm run package:chrome-selfhosted` with the backed-up
  key placed at `release/keys/crx-private.pem`; the zip stage is
  deterministic, so the regenerated `updates.xml` matches the published
  `.crx` byte for byte.

## Hosting the update manifests (GitHub Pages)

`updates/chrome/updates.xml` and `updates/firefox/update.json` are committed
to the repo root `updates/` folder and generated by
`scripts/generate-updates.mjs` — deterministic, versioned from
`package.json`. The `.crx`/`.xpi` binaries are **not** committed; they live
as GitHub Release assets on tag `v<version>`, which is what `codebase` /
`update_link` point at.

Branch-based GitHub Pages only accepts `/` or `/docs` as the publishing
folder (per GitHub's Pages API), so enable the repo root as the source —
`updates/` is then served at exactly the URLs the manifests reference, and
the (already public) source tree is web-visible:

```sh
gh api -X POST repos/bejiihiu/faceit-sidebar-rail/pages \
  -f build_type=legacy -F source[branch]=main -F source[path]=/
```

An empty `.nojekyll` at the repo root keeps Pages from Jekyll-processing
the manifests. If narrower exposure is ever wanted, switch Pages to a
workflow build that stages only `updates/` — the URLs stay the same.

## Why there is no in-popup update checker

A checker inside the extension would need `host_permissions` plus network
calls in **store** builds, where the store already auto-updates after
certification. That is extra permission surface and review friction for a
channel that gains nothing. Update checks belong to the browser and the
channel that delivered the install, which is how the three mechanisms
above work.

## Verified vs inferred

Verified in-repo (tests + local runs): all five target manifests, CRX3
header/signature/id derivation (checked against Chromium's
`crx_creator.cc` algorithm, RSA PKCS#1 v1.5 + SHA-256, with an independent
test-side verifier), `updates.xml`/`update.json` structure and hashes,
zip/xpi byte equality, key reuse stability. Not verified here: live
installs in Firefox/Chrome/Edge (no Firefox binary on the dev machine;
unpacked loads and store submissions are user actions), AMO signing
(needs the account holder's AMO credentials), and Pages actually serving
the files (needs the one-time enable command above, after merge).
