# Mokun Website

Static marketing site for Mokun, published to GitHub Pages by `.github/workflows/website.yml`
(started by hand until launch day). Plain HTML, CSS and a small script; every asset is
local (fonts, icons, screenshots).

| File                                                                                                     | Language | Purpose                                                                          |
| -------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| `index.html`                                                                                             | English  | Landing page (written by `tools/build-pages.mjs`); English only for now          |
| `404.html`                                                                                               | English  | What GitHub Pages shows for a missing path (also `tools/build-pages.mjs`)        |
| `impressum.html`, `privacy.html`, `app-privacy.html`, `extension-privacy.html`                           | English  | Legal notice and the three privacy policies (written by `tools/build-legal.mjs`) |
| `de/impressum.html`, `de/datenschutz.html`, `de/app-datenschutz.html`, `de/erweiterung-datenschutz.html` | German   | The same four pages; the German texts are the legally binding ones               |

The look is a riso print — flat apricot and paper, ink lines, hard offset prints, paper grain — the
same as the Windows installer (`apps/tauri-gui/installer/setup/ui/`) and the Mac disk image
(`packages/swift-gui/dmg/`). `design-spec.md` has the rules and the story; `research-notes.md`
what other agent sites do and what this page takes from them.

## Editing the landing page

The page is built from one template: the words are in `tools/copy/en.mjs`, the structure in
`tools/build-pages.mjs`. One idea per screen: hero with the tour, a "Works with" belt of
providers, a Chat / Code / Design switch with one big picture each, the cache demo, three tiles
on what makes local models work, one big automation card and a sheet of smaller features, the
ways in, open source, the download cards and the questions. Then:

```bash
node marketing/mokun_website/tools/build-pages.mjs     # writes index.html and 404.html, formatted
```

Never edit `index.html` by hand — the next build overwrites it. `tools/copy/de.mjs` only holds the
header and footer words of the German legal pages; a German landing page can come back from the
history once it is wanted.

The cache demo's numbers: an example session (8,000 tokens, plus 1,200 a turn) and 680 tokens/s
prefill, measured with Qwen3.6-35B-A3B Q8_0 in llama.cpp on an M4 Pro 64 GB; the page says so under
the demo (`CACHE` in `build-pages.mjs`).

The legal pages work the same way: change the words in `tools/copy/legal-en.mjs` and `legal-de.mjs`
(German first; it is the binding text), then `node marketing/mokun_website/tools/build-legal.mjs`.
`tools/legal-pages.mjs` holds the file names and the footer links, `tools/page-chrome.mjs` the
`<head>`, header and footer of every page; both builds share them, and the legal pages take the
header and footer words from the landing copy. When the
app starts or stops talking to a host, change section 4 of the app privacy page and the extension
store copy in `apps/browser-extension/store/PRIVACY.md` in the same commit.

## Local preview

```bash
python3 marketing/mokun_website/tools/serve.py
# open http://localhost:8091
```

The icon sprite (`<use href>`) and the wordmark (a CSS mask) need `http://`, not `file://`. The
script sends `Cache-Control: no-store`, so a plain reload always shows the latest build, and it
answers a missing path with `404.html`, as GitHub Pages does. `404.html` links and loads everything
from the site root (`/`), because Pages shows it at any depth.

## Downloads

The download cards (`get` in the copy) look the same before and after the first release: macOS,
Windows and Linux with their buttons, the Chrome extension and the iPhone app as "Coming soon".
Every button starts on the latest release page; `assets/js/site.js` asks the GitHub API for the
latest release of `mokun-app/mokun` and points each button at its own file (the patterns follow
`scripts/release/assemble-release.mjs`). The visitor's system gets the "This computer" mark, and
Windows on ARM gets the ARM installer as its main button. When the iPhone app and the extension
are in their stores, give their cards a link in the copy.

## Structure

```
assets/
  css/site.css           all styles: riso palette, light and dark (the theme switch and the
                         system setting), the landing page and the legal pages
  js/site.js             theme switch, header rule, rise on scroll, tour, mode switch, cache demo,
                         download cards
  fonts/                 TeX Gyre Pagella (Latin subset) + Geist, with NOTICE.txt
  icons/                 the Phosphor SVG sources the pages use (MIT); the newer ones are cut from
                         the Phosphor font the apps ship (tools/phosphor-from-font.mjs)
  img/providers/         provider marks for the "Works with" belt
  img/icons.svg          sprite built from icons/ by tools/build-icons.mjs
  img/hand/              the brand drawings: app-icon.svg, cup.svg, wordmark.svg (Fraunces Soft as
                         outlines) and the sub-agents' cups (not on the page now); the installer
                         and the disk image use
                         them too, so keep the folder name
  img/shots/             screenshots, `<screen>-<light|dark>.webp`, the phone-width ones
                         `<screen>-narrow-<light|dark>.webp`, and template previews
  img/grain.png, favicon.png, apple-touch-icon.png, og.png   (tools/brand.mjs)
  video/                 the promo tour for the hero, re-encoded for the web (see Video), and
                         its two posters
robots.txt, sitemap.xml  for search engines; add a page to the sitemap when you add one
llms.txt                 a plain summary for AI answer engines
tools/                   page builds, screenshot capture, brand renders
design-spec.md           brand rules, the story and why the page is built the way it is
research-notes.md        what other AI agent sites do, with sources
```

The page reads fully without JavaScript (light theme, the Chat picture in the mode switch, the
cache demo at turn 30, the download buttons on the release page); the script adds the theme
switch, the rise animation, the tour player, the mode switch, the share sheet, the slider and the
release lookup. Every motion stops under `prefers-reduced-motion`; the tour then stays on its first frame
with controls, as it does under Save-Data.

## Video

The hero shows the promo tour from `marketing/promo-video/` as a silent
loop without controls: the 16:9 cut on wide screens, the vertical cut on phones, played only while
it is on screen (`tourVideo` in `tools/page-chrome.mjs`, the player in `assets/js/site.js`). The
files here are web encodes of the rendered cuts, without sound, streamed as they play (faststart):

```bash
cd marketing
ffmpeg -i promo-video/out/mokun-promo.mp4 -an -vf scale=1280:-2 -c:v libx264 -preset slow -crf 27 \
  -pix_fmt yuv420p -movflags +faststart mokun_website/assets/video/promo.mp4
ffmpeg -i promo-video/out/mokun-promo-short.mp4 -an -vf scale=720:-2 -c:v libx264 -preset slow -crf 27 \
  -pix_fmt yuv420p -movflags +faststart mokun_website/assets/video/promo-tall.mp4
```

The posters are each cut's first frame as WebP, so the loop starts without a jump; they sit
behind the video until its first frame arrives.

## Screenshots

Every screenshot is the real app with invented data — no real chats, names or files — and the page
says so once, under the first screen. The screens share one invented household: a teacher who
also helps run a linen shop.

- **Desktop** — the Tauri client (macOS presentation) driven by the scripted capture harness with
  the website fixture (`?parity=1&fixture=site&scene=quotes|receipts|code&lang=en`,
  `apps/tauri-gui/src/test/fixtures/site-showcase.ts`) and the dev-harness pages, whose own demo
  text `tools/restage.mjs` swaps for the same story (`--lang de` still writes a German set for a
  German page later). Each screen is taken in the
  light and the dark theme; the page shows the one that matches its own theme.
- **Chrome extension** — its built connect page with a Chrome API stub and invented tabs.
- **Phone width** (`*-narrow-*.webp`) — the receipts chat and the code answer in the app's own
  narrow window (540 and 440 px), so phones get readable text instead of a shrunk desktop window;
  the automation editor has no narrow layout, so its phone screen is a crop of the desktop one.
  `capture.mjs narrow`, after `automation`.
- **Design templates** (`template-*.webp`) — preview images of real templates from the app's
  design pack (the installed app's `Resources/runtime/design-pack/previews/`), all from the
  OpenDesign project (Apache-2.0), named as such on the page.
- **iPhone** (`phone-chat-light.webp`, `phone-chat-dark.webp`) — the real Companion view rendered in
  the iOS simulator from a temporary XCTest (a `UIWindow` in the test host's window scene, seeded
  with an invented `CompanionState`, `overrideUserInterfaceStyle` for the theme, `drawHierarchy`
  to PNG), then converted to WebP. The test is not kept in the repo; redo it the same way when the
  phone UI changes. The page draws the phone around it (bezel, status bar, island).

```bash
npm --prefix apps/tauri-gui run dev                                  # one shell
npm run ext:build                                                    # once, for the extension shot
node marketing/mokun_website/tools/capture.mjs                       # the screenshots
node marketing/mokun_website/tools/brand.mjs                         # grain, icons, social card
node marketing/mokun_website/tools/build-pages.mjs                   # then rebuild (image sizes)
```

## Search and AI answers

- Every page's `<head>` (`tools/page-chrome.mjs`) carries the description, canonical and hreflang
  links, Open Graph and Twitter cards (1200 × 630) and a robots line.
- `tools/structured-data.mjs` writes one JSON-LD graph per landing page: Organization, WebSite,
  SoftwareApplication (free, Apache 2.0, the systems, the download) and a FAQPage built from the
  page's own questions. Change a fact there and on the page together.
- `llms.txt` is a short plain-text summary for AI answer engines, `robots.txt` lets every crawler
  in, and `sitemap.xml` lists the pages (bump `lastmod` when a landing page changes).

## Numbers and claims on the page

Read from the code, not from the docs — when one changes, change the copy:

| Claim                                   | Source                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| Context read from the server            | `packages/runtime/src/models/context-window-discovery.ts`                                  |
| Smaller models guided closer            | `models/model-runtime-profile.ts`, `agent/harness-strictness.ts`                           |
| Strict tool schemas, JSON envelope      | `provider/strict-tools.ts`, `orchestrator/structured-tool-mode.ts`                         |
| Sampling from model cards               | `packages/runtime/src/models/sampling-policy.ts`                                           |
| Bundled small models (names)            | `scripts/*-pin.json` (embedding, reranker, OCR, whisper, speech)                           |
| Apache 2.0                              | `LICENSE`, `package.json`                                                                  |
| 27 provider types, ChatGPT plan sign-in | `packages/runtime/src/provider/provider-types.ts`                                          |
| Done gated on checks                    | `packages/runtime/src/agent/qa-gate.ts`, `agent/evidence/`                                 |
| Sandbox, no network but package hosts   | `packages/runtime/src/tools/shell-sandbox/`                                                |
| Checkpoints and rewind                  | `packages/runtime/src/checkpoints/`                                                        |
| 77 connectors                           | `packages/runtime/src/mcp/connector-specs-*.ts`                                            |
| 147 design templates                    | the staged design pack (`example.html` per template)                                       |
| Local servers found on their own        | `packages/runtime/src/provider/local-server-discovery.ts`                                  |
| Byte-stable request start (KV reuse)    | `agent/orchestrator/request-prefix-stability.inventory.test.ts`, `agent/warm-side-call.ts` |
| macOS 26 on Apple silicon, iOS 26       | Xcode deployment targets, `docs/Development.md`                                            |
| Windows / Linux on x64 and ARM          | `.github/workflows/desktop-apps.yml`                                                       |
| Chrome, Edge and Brave                  | `apps/browser-extension/README.md`                                                         |

## Before going public

1. Have the legal texts read by someone with GDPR experience; they were written from the code and from
   the sources named in the commit that added them, not by a lawyer. Open points for the operator are
   listed there too (update-feed host, e-mail reply path, the iPhone app's KaTeX request).
2. Make sure `hello@mokun.app` is a working address that you can also reply from.
3. Turn on Pages for the repository (Settings → Pages → Source: GitHub Actions); on a free
   organization that needs the repository to be public. Enter `mokun.app` under Settings → Pages →
   Custom domain: with a custom Actions workflow GitHub ignores a `CNAME` file, so the site has
   none. At Cloudflare, point the domain at GitHub Pages with "DNS only" until GitHub has issued the
   certificate, then turn on "Enforce HTTPS". `SITE_URL` in `tools/legal-pages.mjs` already says
   `https://mokun.app/` (canonical, hreflang, `og:image`).
4. When the iPhone app and the extension are in their stores, put their links into the copy files and
   into the privacy sections that say "once they are offered".
