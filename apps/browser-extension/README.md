# Mokun browser extension

Lets the Mokun app work in tabs of your own Chrome, Edge or Brave profile, with your sign-ins. It is a fork of the
Playwright browser extension (`NOTICE`); `design.md` describes the architecture and the connect flow. The app and the
extension talk over a loopback WebSocket that the app opens for each request.

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn);
Edge and Brave install from there too. It needs the Mokun desktop app, version 1.0.1 or newer. Start a new chat
afterwards and ask Mokun to use your own browser.

## Develop

```bash
npm run ext:build        # from the repo root: writes apps/browser-extension/dist/
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick `dist/`. The manifest `key`
gives the unpacked build the fixed id `lhmpdiblijjdmcmpeeomjcggaflihpap`, which the Mokun runtime trusts. Reload the
extension after each build.

| Command                 | What it does                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `npm run ext:test`      | Unit tests (vitest, a Chrome API stub)                                              |
| `npm run ext:typecheck` | `tsc` over `src/`                                                                   |
| `npm run ext:package`   | Builds, drops `key` from the manifest, zips to `release/`                           |
| `npm run icons`         | In this folder: regenerates `public/icons` from the app icon (macOS `sips`)         |
| `npm run store:assets`  | In this folder: regenerates the promo tile and screenshots in `store/` (Playwright) |

Texts live in `public/_locales/<lang>/messages.json` (en, de, es, fr, ja, zh_CN) and follow the glossaries in
`contracts/l10n-glossary`. Colors come from the Tauri palette (`apps/tauri-gui/src/ui/theme`). `store/` holds the
Chrome Web Store listing; `store/SUBMISSION.md` is the checklist for uploading a new version.
