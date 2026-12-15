# Mokun install engine (Windows)

One engine installs Mokun, updates it in place and removes it. The offline
installer (`Mokun-Setup-<version>-<arch>.exe`) and the app's own updater use
the same code, so an update is never "uninstall, then install again".

| Crate     | Binary              | Role                                                                                             |
| --------- | ------------------- | ------------------------------------------------------------------------------------------------ |
| `engine/` | — (`mokun-install`) | Release manifest, component packs, install root, staging, activation, rollback, update plan      |
| `pack/`   | `mokun-pack`        | Build side: splits a built app into components, writes the update feed and the offline installer |
| `setup/`  | `mokun-setup`       | The installer window (`setup/ui/index.html`), install / update / uninstall, Windows integration  |

The window's page opens as is in a browser for design work: it names the app's
fonts and the brand's wordmark by relative path, and `setup/build.rs` embeds
them when the setup is built.

## How a release is laid out

A release is a small **manifest** (`<build>/manifest.json`, signed with
ed25519 in `manifest.json.sig`) naming **components**. Each component is one
`tar` + `zstd` **pack** named by its sha256 (`packs/<sha256>.tar.zst`). Which
file belongs to which component is `components.json` (longest path prefix
wins): the shell and Mokun's own JavaScript change on every build, third-party
`node_modules`, Node, Python, ffmpeg, Chromium and the models rarely do. A
component's digest covers its files' paths, sizes and hashes, so equal digests
mean identical files whatever the compressor did. The manifest also carries the
release's changelog as optional Markdown `notes` (`mokun-pack release --notes
<file>`, trimmed, an empty file means none; `build-windows-installer.mjs` passes
`docs/releases/<version>.md` when it exists). It sits in the signed manifest, not
in the unsigned pointer, so the release signature covers the text, and it is
recorded with the install, so an update staged earlier still has its notes.
Manifests without the field still parse; older clients ignore it.

```text
feed/
  latest.json                 → which build is current (unsigned pointer; a release
                                publishes it flat as latest-<target>.json, see below)
  <build>/manifest.json(.sig) → components, digests, packs, release notes
  packs/<sha256>.tar.zst      → content-addressed, shared by every build
```

The offline installer is `mokun-setup.exe` with the manifest, the signature
and every pack appended (`engine/src/payload.rs`); the bytes before the
payload are the bare setup program, which the install keeps as
`Uninstall Mokun.exe`.

## How an install is laid out

```text
%LOCALAPPDATA%\Programs\Mokun\
  Mokun.exe                 the active version's shell; shortcuts, mokun:// and autostart point here
  mokun-install.json        { current, previous, feed }
  Uninstall Mokun.exe       setup without payload: uninstaller and post-update relauncher;
                            shipped in the shell component, so updates renew it too
  versions\<version>+<build>\   one folder per version: shell + runtime, python, ffmpeg, tools, ms-playwright
```

Per user, no administrator rights. Settings, chats and credentials live in
`%APPDATA%\mokun`, the webview profile in `%LOCALAPPDATA%\app.mokun.desktop`;
neither is touched by an update.

**Staging** a new version writes `versions\<label>.partial`: every component
whose digest equals the running version's is hard-linked from it, the rest is
unpacked from its pack with the pack's sha256 checked while it streams. Only
a complete folder is renamed into place. **Activation** copies the version's
shell to `Mokun.exe.new`, moves a running `Mokun.exe` aside (Windows allows
renaming a running executable), renames the new one in and flips
`mokun-install.json`. A running Mokun keeps the version folder it started
with (`src-tauri/src/install_layout.rs` pins it), so its runtime never moves
underneath it; the next start runs the new version. The previous version
stays for rollback until a later cleanup.

## Updates

- **Offline installer over an existing install**: the window says "Update",
  stages the new version (unchanged components hard-linked), activates it.
- **In the app** (`src-tauri/src/app_update.rs`): 45 s after start and then
  every six hours the shell fetches `latest-<target>.json` (`feed::pointer_file`); for a newer build it
  verifies the manifest against the release key compiled into the shell,
  downloads only the packs of changed components to `downloads\`, stages,
  activates, and the webview says "Mokun <version> is ready"
  (`app/use-app-update.ts`). With release notes the toast offers "What's new",
  which opens `features/shell/UpdateNotesDialog.tsx` (the notes rendered by
  `MarkdownRenderer`, Later / Restart); a manual check and Help › Restart to
  update open it directly. Without notes the toast says "Restart". Restart
  starts `Uninstall Mokun.exe
--relaunch-after <pid>`, which waits for the app to quit and starts the new
  `Mokun.exe`. Help › Check for updates runs a round now.

A copy without an install root (a Tauri dev build), without a feed in its
state or built without `MOKUN_RELEASE_PUBLIC_KEY` reports `autoUpdate`
unavailable and never contacts the network.

## Building

On the target Windows machine (the sidecar is staged target-native):

```bash
node apps/tauri-gui/scripts/prepare-backend-sidecar.mjs --release
node apps/tauri-gui/scripts/build-windows-installer.mjs
```

Output: `apps/tauri-gui/target/mokun-release/Mokun-Setup-<version>-<arch>.exe`
and `…/feed/`. The release workflow publishes the feed as release assets, which have no folders:
`scripts/release/windows-feed-assets.mjs` flattens it to `latest-<target>.json`,
`manifest-<target>-<build>.json(.sig)` and `<sha256>.tar.zst`, and the feed URL is
`https://github.com/<repo>/releases/latest/download` (see `docs/Releasing.md`). Windows on
ARM needs LLVM (`clang`) for `ring` and CMake + MSVC for whisper.cpp.

Environment for a release:

| Variable                    | Meaning                                        |
| --------------------------- | ---------------------------------------------- |
| `MOKUN_RELEASE_SIGNING_KEY` | base64 PKCS#8 ed25519 key (secret)             |
| `MOKUN_RELEASE_PUBLIC_KEY`  | its public half, compiled into shell and setup |
| `MOKUN_UPDATE_FEED`         | feed base URL written into fresh installs      |
| `MOKUN_BUILD_NUMBER`        | build number (default: commit count of `HEAD`) |

Create the release key once and keep the private half out of the repository:

```bash
cargo run --release -p mokun-pack -- keygen --out mokun-release-key.txt
```

It prints the public key. Store the file's content as the CI secret
`MOKUN_RELEASE_SIGNING_KEY` and the public key as the variable
`MOKUN_RELEASE_PUBLIC_KEY`. Losing the private key means installed copies can
no longer be updated in place.

## Setup command line

```text
Mokun-Setup.exe                     install, or update an existing install
Mokun-Setup.exe --silent            same without a window; exit code 0/1
Uninstall Mokun.exe --uninstall     remove (relaunches itself from %TEMP%)
    … --silent [--remove-data]      without a window; optionally delete chats and settings
--root <dir>                        another install root (tests)
```
