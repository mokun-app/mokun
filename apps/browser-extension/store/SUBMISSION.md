# Submit to the Chrome Web Store

The extension is public: <https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn>. A new version starts at _Each version_.

## Once

1. Register a developer account at the Chrome Web Store developer dashboard (one-time fee of US$5, Google account with 2-step verification).
2. Fill in the publisher contact and the trader status that the dashboard asks for (EU rules). A trader's address is shown on the listing.
3. The privacy policy page is built into the website: <https://mokun.app/extension-privacy.html> (source: `marketing/mokun_website/tools/copy/legal-en.mjs`; `PRIVACY.md` is its copy). That address is the privacy policy URL in the dashboard. Chrome asks for a Limited Use statement on the homepage or one click away: the site footer links the page from every page.

## Each version

1. Raise `version` in `public/manifest.json` and `package.json` (a test keeps them equal).
2. `npm run ext:package` from the repo root. The zip is `apps/browser-extension/release/mokun-browser-extension-<version>.zip` and has no `key` in its manifest.
3. Dashboard: **Add new item** (first time) or **Package > Upload new package**, then pick the zip.
4. **Store listing**: default language English. For each language (en, de, es, fr, ja, zh_CN) paste title and description from `listing/<lang>.md`. The short description comes from the manifest. Category: Developer Tools.
5. **Store listing images**: icon `public/icons/icon-128.png`, small promo tile `images/promo-tile-440x280.png`, marquee `images/marquee-1400x560.png` (optional), screenshots `images/<lang>-connect.png` and `images/<lang>-manage.png` (1280x800). Languages without own images use the English ones. Regenerate with `npm run store:assets` in `apps/browser-extension`.
6. **Privacy practices**: paste single purpose, permission justifications, remote code and data usage from `dashboard-answers.md`, and the privacy policy URL.
7. **Distribution**: public (or unlisted for a first test), all regions.
8. **Submit for review.** The `debugger` permission usually gets a manual review that takes longer than a normal one.

## Extension ids

The store build has the id `khnpkbmlkeehkgmfbpclkmdommbjkpnn`, the unpacked build the development id `lhmpdiblijjdmcmpeeomjcggaflihpap`. The store id is `MOKUN_STORE_EXTENSION_ID` in `packages/runtime/src/tools/browser-pane/chrome-extension/extension-profiles.ts`, so the runtime trusts both builds. Mokun 1.0.0 knows only the development id; 1.0.1 and newer know both.
