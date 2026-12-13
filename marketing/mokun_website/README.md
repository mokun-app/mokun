# Mokun Website

Static marketing site for Mokun, published to GitHub Pages by `.github/workflows/website.yml` on
every push to `main` that touches this folder. Plain HTML, CSS and a small script; every asset is
local (fonts, icons, screenshots).

| File                                                                                                     | Language | Purpose                                                                          |
| -------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `index.html`                                                                                             | English  | Landing page (written by `tools/build-pages.mjs`)                                |
| `de/index.html`                                                                                          | German   | Landing page (written by `tools/build-pages.mjs`)                                |
| `variant/`                                                                                               | English  | Design variant “SaaS 2026”: dark, animated, not indexed                          |
| `hand/`                                                                                                  | English  | Design variant “Mokun”: the riso cup, Pagella headings, not indexed              |
| `impressum.html`, `privacy.html`, `app-privacy.html`, `extension-privacy.html`                           | English  | Legal notice and the three privacy policies (written by `tools/build-legal.mjs`) |
| `de/impressum.html`, `de/datenschutz.html`, `de/app-datenschutz.html`, `de/erweiterung-datenschutz.html` | German   | The same four pages; the German texts are the legally binding ones               |

## Editing the landing page

Both languages come from one template so they cannot drift apart. Change the words in
`tools/copy/en.mjs` and `tools/copy/de.mjs`, the structure in `tools/build-pages.mjs`, then:

```bash
node marketing/mokun_website/tools/build-pages.mjs     # writes index.html and de/index.html, formatted
```

Never edit the two `index.html` files by hand — the next build overwrites them.

The legal pages work the same way: change the words in `tools/copy/legal-en.mjs` and `legal-de.mjs`
(German first; it is the binding text), then `node marketing/mokun_website/tools/build-legal.mjs`.
`tools/legal-pages.mjs` holds the file names and the footer links that both builds share. When the
app starts or stops talking to a host, change section 4 of the app privacy page and the extension
store copy in `apps/browser-extension/store/PRIVACY.md` in the same commit.

## Local preview

```bash
python3 -m http.server 8091 --directory marketing/mokun_website
# open http://localhost:8091 (English) and http://localhost:8091/de/ (German)
```

The icon sprite is loaded with `<use href>`, which needs `http://`, not `file://`.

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
  css/site.css           all styles; colors mirror the app palette, the hero the logo's apricot
  js/site.js             theme toggle, header hairline, reveal on scroll, downloads
  fonts/                 TeX Gyre Pagella (Latin subset) + Geist, with NOTICE.txt
  icons/                 Phosphor SVG sources (MIT)
  img/icons.svg          sprite built from icons/ by tools/build-icons.mjs
  img/shots/             screenshots (`*-de.webp` for the German page) and template previews
  img/og.png, og-de.png  social preview cards (tools/og.mjs)
tools/                   page build, screenshot capture, the story for the harness pages
design-spec.md           brand rules and why the page is built the way it is
```

The page reads fully without JavaScript; the script adds the theme toggle, the reveal animation
and the release lookup.

## Screenshots

Every screenshot is the real app with invented data — no real chats, names or files. The page
follows one made-up person through a Monday, so the shots share one story:

- **Desktop** — the Tauri client (macOS presentation, plus its Windows and Linux window chrome)
  driven by the scripted capture harness with the website fixture
  (`?parity=1&fixture=site&scene=quotes|receipts|code&lang=en|de`,
  `apps/tauri-gui/src/test/fixtures/site-showcase.ts`) and the dev-harness pages, whose own demo
  text `tools/restage.mjs` swaps for the same story in each language.
- **Chrome extension** — its built connect page with a Chrome API stub and invented tabs.
- **Design templates** (`template-*.webp`) — preview images of real templates from the app's
  design pack (the installed app's `Resources/runtime/design-pack/previews/`), all from the
  OpenDesign project (Apache-2.0), named as such on the page.
- **iPhone** (`phone-*.webp`) — the real Companion views rendered in the iOS simulator from a
  temporary XCTest (a `UIWindow` in the test host's window scene, seeded with an invented
  `CompanionState`, `drawHierarchy` to PNG, run with `-testLanguage de` for the German set),
  then converted to WebP. The test is not kept in the repo; redo it the same way when the phone
  UI changes.

```bash
npm --prefix apps/tauri-gui run dev                                  # one shell
npm run ext:build                                                    # once, for the extension shot
node marketing/mokun_website/tools/capture.mjs                       # English set
node marketing/mokun_website/tools/capture.mjs --lang de             # German set
node marketing/mokun_website/tools/og.mjs                            # both social cards
```

## Numbers and claims on the page

Read from the code, not from the docs — when one changes, change the copy:

| Claim                                   | Source                                                    |
| --------------------------------------- | --------------------------------------------------------- |
| Apache 2.0                              | `LICENSE`, `package.json`                                 |
| 27 provider types, ChatGPT plan sign-in | `packages/runtime/src/provider/provider-types.ts`         |
| 77 connectors                           | `packages/runtime/src/mcp/connector-specs-*.ts`           |
| 147 design templates                    | the staged design pack (`example.html` per template)      |
| Local servers found on their own        | `packages/runtime/src/provider/local-server-discovery.ts` |
| macOS 26 on Apple silicon, iOS 26       | Xcode deployment targets, `docs/Development.md`           |
| Windows / Linux on x64 and ARM          | `.github/workflows/desktop-apps.yml`                      |
| Chrome, Edge and Brave                  | `apps/browser-extension/README.md`                        |
| Import from ChatGPT and Claude          | `packages/runtime/src/import/`                            |
| Six UI languages                        | `apps/tauri-gui/src/i18n/ui-locales.ts`                   |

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
