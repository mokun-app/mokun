# Releasing Mokun

A release is a tag. Pushing `v<version>` runs `.github/workflows/release.yml`, which builds every download and ends with a **draft** GitHub Release. You review the draft and publish it by hand; publishing is the rollout, because both update feeds are release assets (see _Feeds_).

## Cut a release

1. Bump the one version: `node scripts/release/version.mjs set 1.1.0` (or `patch` / `minor` / `major`). It writes every manifest, lockfile, Cargo file and Xcode project; `check` verifies them.
2. Write `docs/releases/1.1.0.md` (see _Release notes_) and commit it together with the bump.
3. Tag the commit and push the tag: `git tag v1.1.0 && git push origin v1.1.0`. The tag must equal the version and the version needs its notes file; the `plan` job fails otherwise, before anything is built.
4. The jobs that sign pause until a reviewer of the `release` environment approves them. Approve.
5. Wait. The build number is the commit count of the tag (`scripts/release/build-number.mjs`).
6. Open the draft (Releases → Drafts). It holds the artifacts below and the notes from `docs/releases/1.1.0.md` followed by the download section. Download and try the `.dmg` and the Windows installer, then **Publish**.

`release.yml` run by hand (Actions → Release → Run workflow) on a branch builds everything and keeps the files as an artifact; it drafts nothing. `desktop-apps.yml` builds single unsigned targets for testing.

## Release notes

`docs/releases/<version>.md` is the one source of the release text. `scripts/release/release-notes.mjs` reads it for three consumers: the body of the GitHub release (followed by the download section of `docs/releases/downloads.md`, where `{{version}}` is the version), the Mac appcast (Sparkle shows it in the update dialog) and the signed Windows update manifest. Edit the file, not the draft: changing the body on GitHub later does not change what the in-app update dialogs show.

Write what people should read inside the app: no title line (the dialog has its own), short sections with headings, paragraphs, lists, **bold**, links and `inline code`. No tables and no images, the update dialogs do not draw them. Download links and install commands belong to `docs/releases/downloads.md`, not to the notes.

## What a release holds

| File                                              | What                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `Mokun-<version>.dmg`                             | macOS: signed, notarized, stapled                                                    |
| `appcast.xml`                                     | macOS update feed (Sparkle)                                                          |
| `Mokun-<version>-from-<build>.delta`              | macOS: small updates from the last two releases, by the build number they start from |
| `Mokun-Setup-<version>-x64.exe` / `-arm64.exe`    | Windows installer                                                                    |
| `latest-<target>.json`, `manifest-…`, `*.tar.zst` | Windows update feed: pointer, signed manifest and packs, one per build               |
| `*.deb`, `*.rpm`                                  | Linux, amd64 and arm64                                                               |
| `mokun-browser-extension-<ext version>.zip`       | browser extension for the store                                                      |
| `third-party-sources-<version>.tar.gz`            | the LGPL source offer (below)                                                        |
| `SHA256SUMS`                                      | checksum of every file above                                                         |

Every file also has build provenance (`actions/attest-build-provenance`): `gh attestation verify <file> --repo mokun-app/mokun`. Attestations need a public repository (or GitHub Enterprise Cloud); in a private repository the `release` job fails at that step.

Windows installers are not Authenticode-signed yet; the update feed is signed with its own key (below), so in-app updates are verified either way. Linux has no self-update: a new `.deb` / `.rpm` is installed by hand.

## Secrets

Create a GitHub Environment named `release` (Settings → Environments), add yourself as required reviewer, and put these in it. Only the jobs that sign use the environment; normal CI never sees them.

| Name                        | Kind     | What                                                                                                                                               |
| --------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MACOS_CERT_P12_BASE64`     | secret   | the Developer ID Application certificate with its private key, exported from Keychain Access as `.p12`, then `base64 -i cert.p12 \| pbcopy`        |
| `MACOS_CERT_PASSWORD`       | secret   | the password you gave that `.p12`                                                                                                                  |
| `ASC_KEY_P8`                | secret   | App Store Connect API key (Users and Access → Integrations → Keys), the whole `.p8` file text, for `notarytool`                                    |
| `ASC_KEY_ID`                | secret   | that key's ID                                                                                                                                      |
| `ASC_ISSUER_ID`             | secret   | the issuer ID shown above the key list                                                                                                             |
| `SPARKLE_ED_PRIVATE_KEY`    | secret   | Sparkle's EdDSA private key (`generate_keys -x`); its public half is `SUPublicEDKey` in the Mac app's Info.plist                                   |
| `MOKUN_RELEASE_SIGNING_KEY` | secret   | the Windows feed's ed25519 key: `cargo run --release -p mokun-pack -- keygen --out key.txt` in `apps/tauri-gui/installer`, then the file's content |
| `MOKUN_RELEASE_PUBLIC_KEY`  | variable | the public key `keygen` printed; compiled into the Windows shell and setup program                                                                 |

Losing `SPARKLE_ED_PRIVATE_KEY` or `MOKUN_RELEASE_SIGNING_KEY` means installed copies can no longer be updated in place: keep a copy in your password manager. A missing secret stops the job with its name.

## Feeds

Clients read `https://github.com/mokun-app/mokun/releases/latest/download/<file>`; GitHub redirects that to the newest **published, non-draft** release, so a draft changes nothing for anyone until you publish it.

- **macOS**: Sparkle fetches `appcast.xml` (`SUFeedURL`). `scripts/release/make-appcast.mjs` writes it with the DMG's length and EdDSA signature; the enclosure points at the tagged asset `…/releases/download/v<version>/Mokun-<version>.dmg`, and the deltas to this version are listed beside it.
- **Windows**: the app fetches `latest-<target>.json` (for example `latest-x86_64-pc-windows-msvc.json`), then the signed manifest and only the packs of components that changed, all from the same base. `MOKUN_UPDATE_FEED` is set to that base at build time (`build-tauri.yml`). `scripts/release/windows-feed-assets.mjs` flattens the folder tree `mokun-pack` writes, because release assets have no folders. Details: `apps/tauri-gui/installer/README.md`.

## Local signing

`scripts/sign-mac-app.sh <Mokun.app> "<identity>"` signs a built app inside-out (every Mach-O by magic bytes, then the nested bundles, then the app) with the hardened runtime. CI runs it before notarizing. `scripts/release/notarize.mjs` uploads the app and the disk image and then asks Apple for the verdict until there is one, so a dropped connection or a crash of `notarytool` does not end the build. `--dry-run` lists what it would sign. The first local run may ask for access to the login keychain: choose Always Allow.

## LGPL source offer

Mokun loads or starts a few LGPL components unmodified: libvips (a shared library, through sharp), FFmpeg (a separate executable, Linux and Windows), Playwright's ffmpeg (a separate executable, Mac) and enum-tools (plain Python files). `third-party-sources-<version>.tar.gz` holds the exact upstream source of the versions that ship, `SOURCES.json` (origin, sha256 and how each was verified) and a `README.txt` on replacing a library with your own build. `scripts/release/lgpl-sources.mjs` derives it from `scripts/bundle-package-lock.json`, `scripts/ffmpeg-pin.json`, `scripts/python-packages-pin.json`, `scripts/release/third-party-assets.json` and `scripts/release/lgpl-sources.json`: bumping a pin changes the offer, nobody edits it. `THIRD_PARTY_NOTICES` points here.

## Mac updates (Sparkle)

The Mac app updates itself with Sparkle 2. It reads `https://github.com/mokun-app/mokun/releases/latest/download/appcast.xml`; GitHub redirects that to the newest published release, so publishing a draft release is the rollout. Updates are signed with EdDSA only: the app carries the public key (`SUPublicEDKey` in `packages/swift-gui/Mokun/Info.plist`), the release carries a signature of the DMG in the appcast.

- `scripts/release/make-appcast.mjs` writes `appcast.xml` for one release: `--dmg <path> --version <x.y.z> --build <n> --min-system 26.0 --download-url <url> --out <appcast.xml>`. It embeds `docs/releases/<version>.md` as the item's Markdown description (never a `releaseNotesLink`: Sparkle prefers a link and would show the whole web page) and signs the DMG with the private key in the environment variable `SPARKLE_ED_PRIVATE_KEY` (base64 of the 32-byte seed, the text Sparkle's `generate_keys` exports). `release.yml` runs it after the DMG is stapled and uploads `appcast.xml` as an asset of the release.
- `scripts/release/mac-deltas.mjs` runs before that. For each of the last two published releases it downloads the DMG, checks its checksum, builds a Sparkle delta to the new app, applies it once and compares the result file by file with the new app. A delta that fails is left out with a warning in the run; the release goes on. Sparkle picks the delta that starts from the installed build and downloads the whole DMG when there is none or when it fails.
- Measured from 1.5.0 to 1.7.0: 94 MB instead of 1.8 GB with a new Chromium in between, about 8 MB without.
- `--build` is the build number (`scripts/release/build-number.mjs`), which must equal the app's `CFBundleVersion`; Sparkle compares it, not the version.
- The app is not sandboxed, so Sparkle's installer XPC services are not needed. The release build compiles with `CODE_SIGNING_ALLOWED=NO`; `scripts/sign-mac-app.sh` then signs everything inside the app, `Sparkle.framework` included, with the one Developer ID identity. Never sign the framework with another team.

### The private key

The private key lives in the owner's login keychain (generic password, service `Mokun Sparkle EdDSA`, account `mokun-app`). It is never committed. To put it into the GitHub secret, the owner runs once:

```bash
security find-generic-password -s "Mokun Sparkle EdDSA" -w | gh secret set SPARKLE_ED_PRIVATE_KEY --env release -R mokun-app/mokun
```

Also store the same value in the owner's password manager: losing it means no installed copy can be updated any more (a new key would need every user to install a build by hand).
