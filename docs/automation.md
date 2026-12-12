# Release automation (GitHub Actions)

Pushing a git tag `vX.Y.Z` (whose version matches `package.json`) runs
`.github/workflows/release.yml`. Nothing publishes until the owner sets
the GitHub Secrets below and pushes that tag — this page describes the
wiring, not a completed publish.

## Job graph

| Job | Needs | Does |
| --- | --- | --- |
| `gate` | — | Checkout at the tag, verify tag == `package.json` version, `npm ci`, typecheck, lint, full tests, then package edge/chrome/firefox/firefox-selfhosted (and chrome-selfhosted CRX only when the CRX key entry `CRX_PRIVATE_PEM` is present). Uploads `release/` as the `release-assets` artifact. Any failure here stops the whole release: every other job needs `gate` and checks `needs.gate.result == 'success'`. |
| `chrome` | `gate` | Creates the GitHub Release for the tag if absent, else uploads all built assets with clobber (idempotent reruns). This is release-asset publishing only; Chrome Web Store submission stays manual (see below). Needs no store credentials. |
| `firefox` | `gate` | Uploads the Firefox ZIP to AMO, polls validation, creates the version (which submits it for review). |
| `edge` | `gate` | Uploads the Edge ZIP to the existing draft submission, polls the upload operation, publishes the draft, polls the publish operation. |
| `manifests` | `gate` | Regenerates `updates/firefox/update.json` (always) and `updates/chrome/updates.xml` (only when the gate built a CRX), then bot-commits changed manifests to `main` with `[skip ci]`. |

Publish jobs depend only on `gate`, never on each other, so one store
failing does not cancel the others. Tag pushes are the only trigger, so
the manifest bot-commit cannot loop the workflow. A per-tag concurrency
group with `cancel-in-progress: false` serializes runs of the same tag.

## Secrets inventory

All values live in GitHub Secrets (repo Settings → Secrets and variables
→ Actions, or `gh secret set <NAME>`). The scripts read them from the
environment only, fail the job by name when a required one is missing,
and never print values.

| Secrets entry | For | Where to obtain |
| --- | --- | --- |
| `AMO_JWT_ISSUER` | Firefox (AMO) | AMO Developer Hub → Manage API keys (`addons.mozilla.org/developers/addon/api/key/`): the JWT issuer / API key (`user:...:...`). |
| `AMO_JWT_SECRET` | Firefox (AMO) | Same page: the JWT signing key shown once at creation. |
| `EDGE_CLIENT_ID` | Edge | Partner Center → Microsoft Edge program → **Publish API**: the Client ID issued with the API credentials. |
| `EDGE_CLIENT_SECRET` | Edge | Same page: the API key value (current v1.1 flow sends it as `Authorization: ApiKey ...` plus the client id header). Renew before the expiry shown there or the Edge job fails with 401. |
| `EDGE_EXTENSION_ID` | Edge | Partner Center → your extension → **Extension identity**: the Product ID GUID (also the GUID segment in the dashboard URL). Ours is verified by the owner from the submission overview page at setup time; the script rejects non-GUID values. |
| `EDGE_TENANT_ID` | Edge (legacy only) | Optional. Only needed for the legacy v1 OAuth flow: the tenant GUID segment of the OAuth URL shown on the Publish API page. Leave unset for the current ApiKey flow. |
| `CRX_PRIVATE_PEM` | Chrome self-hosted CRX (optional) | Export of the existing local signing key (below). When absent, CI skips CRX packaging and the chrome update manifest regeneration, with a warning — the Firefox manifest and all store jobs still run. |

Setting values:

```sh
gh secret set AMO_JWT_ISSUER
gh secret set AMO_JWT_SECRET
gh secret set EDGE_CLIENT_ID
gh secret set EDGE_CLIENT_SECRET
gh secret set EDGE_EXTENSION_ID
# optional, legacy Edge OAuth flow only:
gh secret set EDGE_TENANT_ID
```

### Edge credentials, honestly

The Microsoft Learn pages list two auth generations for the Edge
Add-ons Update API (see “Verified API contracts”):

- **v1.1 (current):** Partner Center shows a Client ID and API keys.
  Enable it via Microsoft Edge → **Publish API** → “enable the new
  experience” → **Create API credentials**. Requests send
  `Authorization: ApiKey <key>` and `X-ClientID: <client id>`.
- **v1 (legacy):** Partner Center showed a Client ID, client secrets,
  and an OAuth URL. You POST a client-credentials grant to that
  tenant OAuth endpoint (`https://login.microsoftonline.com/<tenant>/...`) with
  scope `https://api.addons.microsoftedge.microsoft.com/.default` and
  send the returned bearer value. This script keeps that mode when
  `EDGE_TENANT_ID` is set; Microsoft documents v1 support as ended
  2024-12-31, so prefer v1.1 and leave `EDGE_TENANT_ID` unset.

There is no Azure-AD-app-registration step for this API and no
tenant of your own to create: the earlier draft of this flow described
Account-settings app registration (that belongs to the Partner Center
submission API for MSIX apps, a different surface). For Edge Add-ons,
the Publish API page above is the whole credential setup. Note the
API only **updates an already-published product** — there is no
endpoint to create a product or edit listing metadata, so the first
Edge submission still happens in Partner Center by hand.

### AMO credentials

Create API keys at
`https://addons.mozilla.org/en-US/developers/addon/api/key/`
(Developer Hub → your account → Manage API keys). The issuer looks
like `user:12345:67`; the signing key is shown once. The script signs
a fresh HS256 JWT (`iss`, `iat`, `exp` 60s out, `jti`) per request and
sends it as `Authorization: JWT ...`, per Mozilla’s auth docs.

### CRX signing key export

The permanent key lives at `release/keys/crx-private.pem` on the
publisher machine (gitignored; back it up in a credential vault).
CI must never generate a fresh key — that changes the extension id.
Export it once:

```sh
# bash / Git Bash
gh secret set CRX_PRIVATE_PEM --body "$(cat release/keys/crx-private.pem)"
```

```powershell
# PowerShell
Get-Content -Raw release/keys/crx-private.pem | gh secret set CRX_PRIVATE_PEM
```

In CI the gate writes that value to `release/keys/crx-private.pem`,
runs `npm run package:chrome-selfhosted`, deletes the key file again,
and excludes `release/keys/` from the uploaded artifact.

## Release flow

1. Bump (`npm version --no-git-tag-version <v>`), with the changelog
   entry in the same commit.
2. Update-manifests are generated by CI: the `manifests` job regenerates
   them from the tagged build and bot-commits any change to `main`
   (`chore: update manifests for vX [skip ci]`), so GitHub Pages picks the
   new version up right after publishing. No local pre-generation needed;
   locally `npm run package:all` regenerates them too if you want to
   preview the exact files.
3. Tag and push: `git tag v<v> && git push origin v<v>`.
4. Watch the Actions run: gate first, then the four independent jobs.
5. Reruns are safe where the APIs allow it: release assets clobber,
   the Edge draft upload overwrites the draft package, the manifest
   commit is a no-op when unchanged. AMO is the exception by design —
   a version AMO already has fails the Firefox job with a clear
   “already exists” message instead of guessing.

## Failure triage per job

- **gate** — tag mismatch, or typecheck/lint/test/package failure.
  Read the failing step; nothing downstream ran. Fix on a branch,
  re-tag (move the tag only before publishing anything from it).
- **chrome** — `gh` errors (permissions, tag verification). Needs
  `contents: write` (set in the workflow) and the pushed tag to exist.
- **firefox** — missing `AMO_JWT_*` values fail by name before any
  request. Validation failures print the AMO validation messages.
  A 409 means that version is already on AMO. AMO validation/review
  timing belongs to Mozilla; the job only waits for validation, then
  the version-create response (`unreviewed` = submitted).
- **edge** — 401 usually means an expired or wrong API key (renew on
  the Publish API page). Operation failures print the documented
  `errorCode` and error list (e.g. a submission already in review).
  Remember the API updates an existing product only.
- **manifests** — a rejected push (branch protection or `main` moved)
  fails this job visibly without affecting store publishing; commit
  the regenerated `updates/` files by hand in that case. Absence of
  a missing CRX key entry is a warning, not a failure: the chrome manifest
  then keeps its previously committed contents.

## Manual fallback

Everything CI does stays available locally, unchanged:

```sh
npm run package:all            # build + package every target
npm run publish:firefox        # AMO upload/poll/submit (needs AMO_JWT_* in env)
npm run publish:edge           # Edge draft upload/publish (needs EDGE_* in env)
npm run publish:chrome         # GitHub Release create-or-clobber (needs gh auth)
node scripts/publish/verify-tag.mjs v<v>
```

Chrome Web Store submission remains manual: upload the Chrome ZIP in
the Chrome Web Store developer dashboard as today. Automating it with
the Chrome Web Store API (OAuth client, upload + publish calls) is
future work, deliberately out of scope here.

## Verified API contracts

Checked against official docs on 2026-12-13 (no live calls were made —
store credentials are not available in the dev environment):

- **Edge Add-ons Update API** — endpoints, ApiKey vs legacy OAuth
  header shapes, raw-zip upload to the existing draft, operation
  polling states (`InProgress`/`Succeeded`/`Failed`):
  <https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api>
  and
  <https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/addons-api-reference>
- **AMO v5 Submission API** — `POST /api/v5/addons/upload/` (multipart
  field `upload`, `channel=listed`), `GET /api/v5/addons/upload/<uuid>/`
  (`processed`/`valid`/`validation`), version create at
  `POST /api/v5/addons/addon/<guid>/versions/` with `{upload: uuid}`
  (creates *and* submits for review), create-or-edit
  `PUT /api/v5/addons/addon/<guid>/` fallback:
  <https://mozilla.github.io/addons-server/topics/api/addons.html>
- **AMO JWT auth** — HS256, `iss` = API key, `exp` ≤ 5 min,
  `Authorization: JWT <jwt>`:
  <https://mozilla.github.io/addons-server/topics/api/auth.html>
- **GitHub Actions** — tag filters, per-tag concurrency without
  cancel-in-progress, job permissions, artifact v4:
  <https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax>
  and the trigger docs linked from it.

Two places where the original brief described APIs that do not match
the current docs, and what shipped instead: Edge has no draft-create
endpoint and no multipart upload (raw zip to the existing draft,
publish = `POST .../submissions`), and AMO v5 has no separate
review-submit call (version create is the submission). The publish
scripts implement the documented shapes and say so in their headers.

**Verified vs inferred:** request/response shapes, status fields and
auth headers above are from the cited docs and pinned by offline
tests with injected fetch stubs. Not verified: any live store call
(no credentials in the dev environment), first-submission behavior
on AMO beyond the documented create-or-edit fallback, and Edge
draft state on the owner’s Partner Center product. First real runs
are the owner’s tag pushes after setting the secrets.
