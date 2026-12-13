# Mokun Website

Static marketing site for Mokun, published to GitHub Pages by `.github/workflows/website.yml`
(started by hand until launch day). Plain HTML, CSS and a small script; every asset is
local (fonts, icons, screenshots).

| File                                                                                                     | Language | Purpose                                                                          |
| -------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `index.html`                                                                                             | English  | Landing page (written by `tools/build-pages.mjs`)                                |
| `de/index.html`                                                                                          | German   | Landing page (written by `tools/build-pages.mjs`)                                |
| `impressum.html`, `privacy.html`, `app-privacy.html`, `extension-privacy.html`                           | English  | Legal notice and the three privacy policies (written by `tools/build-legal.mjs`) |
| `de/impressum.html`, `de/datenschutz.html`, `de/app-datenschutz.html`, `de/erweiterung-datenschutz.html` | German   | The same four pages; the German texts are the legally binding ones               |

The look is a riso print — flat apricot and paper, ink lines, hard offset prints, paper grain — the
same as the Windows installer (`apps/tauri-gui/installer/setup/ui/`) and the Mac disk image
(`packages/swift-gui/dmg/`). `design-spec.md` has the rules and the story; `research-notes.md`
what other agent sites do and what this page takes from them.

## Editing the landing page

Both languages come from one template so they cannot drift apart. Change the words in
`tools/copy/en.mjs` and `tools/copy/de.mjs` (same keys; German says "du"), the structure in
`tools/build-pages.mjs`, then:

```bash
node marketing/mokun_website/tools/build-pages.mjs     # writes index.html and de/index.html, formatted
```

Never edit the two `index.html` files by hand — the next build overwrites them.

The legal pages work the same way: change the words in `tools/copy/legal-en.mjs` and `legal-de.mjs`
(German first; it is the binding text), then `node marketing/mokun_website/tools/build-legal.mjs`.
`tools/legal-pages.mjs` holds the file names and the footer links, `tools/page-chrome.mjs` the
`<head>`, header and footer of every page; both builds share them, and the legal pages take the
header and footer words from the landing copy. When the
app starts or stops talking to a host, change section 4 of the app privacy page and the extension
store copy in `apps/browser-extension/store/PRIVACY.md` in the same commit.

## Local preview

```bash
python3 -m http.server 8091 --directory marketing/mokun_website
# open http://localhost:8091 (English) and http://localhost:8091/de/ (German)
```

The icon sprite (`<use href>`) and the wordmark (a CSS mask) need `http://`, not `file://`.

## Downloads

The download section asks the GitHub API for the latest release of `mokun-app/mokun`
(`assets/js/site.js`) and fills in one link per asset: the macOS app (`.app.zip` / `.dmg`), the
Windows `Mokun-Setup-*.exe` and the Linux `.deb` / `.rpm` for x64 and ARM, as the Desktop Apps
workflow names them. The big button points at the asset for the visitor's own system. Until the
first release exists (or while the repository is private) the API answers 404 and the page keeps
its "with the first release" state — nothing to switch by hand. The iPhone app and the Chrome
extension link to their stores once they are listed: replace their "soon" text in the copy files.

## Structure

```
assets/
  css/site.css           all styles: riso palette, light and dark (the theme switch and the
                         system setting), the landing page and the legal pages
  js/site.js             theme switch, header rule, rise on scroll, platform tabs, downloads
  fonts/                 TeX Gyre Pagella (Latin subset) + Geist, with NOTICE.txt
  icons/                 the Phosphor SVG sources the pages use (MIT)
  img/icons.svg          sprite built from icons/ by tools/build-icons.mjs
  img/hand/              the brand drawings: app-icon.svg, cup.svg, wordmark.svg (Fraunces Soft as
                         outlines) and the sub-agents' cups; the installer and the disk image use
                         them too, so keep the folder name
  img/shots/             screenshots, `<screen>-<light|dark>[-de].webp`, and template previews
  img/providers/         provider marks, shown as masks in the ink band
  img/grain.png, favicon.png, apple-touch-icon.png, og.png, og-de.png   (tools/brand.mjs)
tools/                   page builds, screenshot capture, brand renders
design-spec.md           brand rules, the story and why the page is built the way it is
research-notes.md        what other AI agent sites do, with sources
```

The page reads fully without JavaScript (light theme, the Windows screen in the platform switch);
the script adds the theme switch, the rise animation, the platform tabs and the release lookup.
Every motion stops under `prefers-reduced-motion`.

## Screenshots

Every screenshot is the real app with invented data — no real chats, names or files — and the page
says so once, under the first screen. The screens share one invented household: a teacher who
also helps run a linen shop.

- **Desktop** — the Tauri client (macOS presentation, plus its Windows and Linux window chrome)
  driven by the scripted capture harness with the website fixture
  (`?parity=1&fixture=site&scene=quotes|receipts|code&lang=en|de`,
  `apps/tauri-gui/src/test/fixtures/site-showcase.ts`) and the dev-harness pages, whose own demo
  text `tools/restage.mjs` swaps for the same story in each language. Each screen is taken in the
  light and the dark theme; the page shows the one that matches its own theme.
- **Chrome extension** — its built connect page with a Chrome API stub and invented tabs.
- **Design templates** (`template-*.webp`) — preview images of real templates from the app's
  design pack (the installed app's `Resources/runtime/design-pack/previews/`), all from the
  OpenDesign project (Apache-2.0), named as such on the page.
- **iPhone** (`phone-chat-dark*.webp`) — the real Companion view rendered in the iOS simulator from
  a temporary XCTest (a `UIWindow` in the test host's window scene, seeded with an invented
  `CompanionState`, `drawHierarchy` to PNG, run with `-testLanguage de` for the German set),
  then converted to WebP. The test is not kept in the repo; redo it the same way when the phone
  UI changes. There is no light phone shot yet.

```bash
npm --prefix apps/tauri-gui run dev                                  # one shell
npm run ext:build                                                    # once, for the extension shot
node marketing/mokun_website/tools/capture.mjs                       # English set
node marketing/mokun_website/tools/capture.mjs --lang de             # German set
node marketing/mokun_website/tools/brand.mjs                         # grain, icons, social cards
node marketing/mokun_website/tools/build-pages.mjs                   # then rebuild (image sizes)
```

## Numbers and claims on the page

Read from the code, not from the docs — when one changes, change the copy:

| Claim                                   | Source                                                          |
| --------------------------------------- | --------------------------------------------------------------- |
| Apache 2.0                              | `LICENSE`, `package.json`                                       |
| 27 provider types, ChatGPT plan sign-in | `packages/runtime/src/provider/provider-types.ts`               |
| Done gated on checks                    | `packages/runtime/src/agent/qa-gate.ts`, `agent/evidence/`      |
| Up to 16 helpers, own git worktree      | `agent/orchestrator/concurrency.ts`, `agent/sub-agent/`         |
| Sandbox, no network but package hosts   | `packages/runtime/src/tools/shell-sandbox/`                     |
| Checkpoints and rewind                  | `packages/runtime/src/checkpoints/`                             |
| 77 connectors                           | `packages/runtime/src/mcp/connector-specs-*.ts`                 |
| 147 design templates                    | the staged design pack (`example.html` per template)            |
| Local servers found on their own        | `packages/runtime/src/provider/local-server-discovery.ts`       |
| Byte-stable request start (KV reuse)    | `agent/orchestrator/request-prefix-stability.inventory.test.ts` |
| Import from LibreChat and Open WebUI    | `packages/runtime/src/import/`                                  |
| macOS 26 on Apple silicon, iOS 26       | Xcode deployment targets, `docs/Development.md`                 |
| Windows / Linux on x64 and ARM          | `.github/workflows/desktop-apps.yml`                            |
| Chrome, Edge and Brave                  | `apps/browser-extension/README.md`                              |
| Import from ChatGPT and Claude          | `packages/runtime/src/import/`                                  |
| Six UI languages                        | `apps/tauri-gui/src/i18n/ui-locales.ts`                         |

## Before going public

1. Have the legal texts read by someone with GDPR experience; they were written from the code and from
   the sources named in the commit that added them, not by a lawyer. Open points for the operator are
   listed there too (update-feed host, e-mail reply path, the iPhone app's KaTeX request).
2. Make sure `hello@mokun.app` is a working address that you can also reply from.
3. Turn on Pages for the repository (Settings → Pages → Source: GitHub Actions). With a custom
   domain, add a `CNAME` file here and change `SITE_URL` in `tools/legal-pages.mjs` (canonical,
   hreflang and `og:image` use it), then rebuild both builds.
4. When the iPhone app and the extension are in their stores, put their links into the copy files and
   into the privacy sections that say "once they are offered".
