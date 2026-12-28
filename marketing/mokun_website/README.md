# Mokun Website

Static marketing site for Mokun, published to GitHub Pages by `.github/workflows/website.yml`
(started by hand until launch day). Plain HTML, CSS and a small script; every asset is
local (fonts, icons, screenshots).

| File                                                                                                     | Language | Purpose                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `index.html`                                                                                             | English  | Landing page (written by `tools/build-pages.mjs`); English only for now                                                              |
| `404.html`                                                                                               | English  | What GitHub Pages shows for a missing path (also `tools/build-pages.mjs`)                                                            |
| `roadmap.html`                                                                                           | English  | What is being built and what is planned (also `tools/build-pages.mjs`)                                                               |
| `app-review.html`                                                                                        | English  | Unlinked, noindex guide for Apple's App Review (`tools/copy/app-review.mjs`)                                                         |
| `play-review.html`                                                                                       | English  | Unlinked, noindex guide for the Google Play review (`tools/copy/play-review.mjs`)                                                    |
| `impressum.html`, `privacy.html`, `app-privacy.html`, `extension-privacy.html`                           | English  | Legal notice and the three privacy policies (written by `tools/build-legal.mjs`)                                                     |
| `de/impressum.html`, `de/datenschutz.html`, `de/app-datenschutz.html`, `de/erweiterung-datenschutz.html` | German   | The same four pages; the German texts are the legally binding ones                                                                   |
| `oauth/client.json`                                                                                      | –        | Who the app is when a user signs in to Hugging Face; its address is the client id (`local-engine/hub-account.ts`), so it never moves |

The look is a riso print — flat apricot and paper, ink lines, hard offset prints, paper grain — the
same as the Windows installer (`apps/tauri-gui/installer/setup/ui/`) and the Mac disk image
(`packages/swift-gui/dmg/`). `design-spec.md` has the rules and the story; `research-notes.md`
what other agent sites do and what this page takes from them.

## Editing the landing page

The page is built from one template: the words are in `tools/copy/en.mjs`, the structure in
`tools/build-pages.mjs`. One idea per screen: hero with the tour, a "Works with" belt of
providers, a Chat / Code / Design switch with one big picture each, three tiles
on what makes local models work, one big automation card and a sheet of smaller features, the
ways in, open source, the download cards and the questions. Then:

```bash
node marketing/mokun_website/tools/build-pages.mjs     # writes index.html and 404.html, formatted
```

The same build writes the roadmap, `roadmap.html`, linked in the header beside FAQ: its words are
in `tools/copy/roadmap.mjs` (what is being built, then what is planned; a plan leaves the list once
it ships and the release notes tell it), its layout in `tools/roadmap-page.mjs`.

Never edit `index.html` by hand — the next build overwrites it. `tools/copy/de.mjs` only holds the
header and footer words of the German legal pages; a German landing page can come back from the
history once it is wanted.

The legal pages work the same way: change the words in `tools/copy/legal-en.mjs` and `legal-de.mjs`
(German first; it is the binding text), then `node marketing/mokun_website/tools/build-legal.mjs`.
`tools/legal-pages.mjs` holds the file names and the footer links, `tools/page-chrome.mjs` the
`<head>`, header and footer of every page; both builds share them, and the legal pages take the
header and footer words from the landing copy. When the
app starts or stops talking to a host, change section 4 of the app privacy page and the extension
store copy in `apps/browser-extension/store/PRIVACY.md` in the same commit.

## Blog and release notes

The blog is written by one build, in English only:

```bash
node marketing/mokun_website/tools/build-blog.mjs
```

- **Posts** are Markdown files in `tools/blog/posts/<slug>.md`. The front matter holds `title`,
  `description` (the lede under the heading and the search snippet), `draft: true` or a `date`
  (`YYYY-MM-DD`), and optionally `author`, the writer's name shown beside the date (without it
  the post is Mokun's and names no one), and `source`, a repository path the post's "Read the
  code" button opens. `tools/blog/markdown.mjs` reads a small subset: headings, paragraphs, lists,
  fenced code, quotes, tables, inline code, bold, italic and links.
- **Nothing goes live while every post is a draft.** Then there is no `blog/` folder, no "Blog"
  link in the header and footer, and no blog lines in `sitemap.xml` or `llms.txt`.
- **Preview:** every build writes the whole blog, drafts included, to `tools/blog/preview/`
  (git-ignored, never published, noindex): `http://localhost:8091/tools/blog/preview/`.
- **Publishing a post:** replace `draft: true` with its `date`, then run `build-blog.mjs` and
  `build-pages.mjs` and `build-legal.mjs` (the header link). The first published post brings the
  blog live: `blog/index.html`, the post pages, the Atom feed `blog/feed.xml`, the release notes and
  the sitemap and `llms.txt` lines.
- **Release notes** (`blog/releases.html`) come from `docs/releases/<version>.md` of every release
  published on GitHub, newest first, dated by the day it was published; a draft or a tag without
  a release stays off the page. The build reads that list with the GitHub CLI (`gh auth login`
  once). Nothing to do after a release: publishing it starts the Website workflow, which writes
  the blog again before every deploy.
- The words around the posts are in `tools/copy/blog.mjs`.

A post follows the page's copy rules (`design-spec.md`): plain and concrete, every number from the
code or a measurement it names, and examples built from invented data.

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

The download cards (`get` in the copy) are macOS, Windows and Linux with their buttons. Below them
one line links the extension in the Chrome Web Store (`EXTENSION_STORE_URL` in
`tools/legal-pages.mjs`) and one says the iPhone app is "Coming soon".
Every download button starts on the latest release page; `assets/js/site.js` asks the GitHub API for the
latest release of `mokun-app/mokun` and points each button at its own file (the patterns follow
`scripts/release/assemble-release.mjs`). The visitor's system gets the "This computer" mark, and
Windows on ARM gets the ARM installer as its main button. When the iPhone app is in
the App Store, give its line a link the same way.

## Structure

```
assets/
  css/site.css           all styles: riso palette, light and dark (the theme switch and the
                         system setting), the landing page and the legal pages
  js/site.js             theme switch, header rule, rise on scroll, tour, mode switch, download
                         cards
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
blog/                    written by tools/build-blog.mjs once a post is published (see Blog and
                         release notes)
robots.txt, sitemap.xml  for search engines; add a page to the sitemap when you add one
llms.txt                 a plain summary for AI answer engines
tools/                   page builds, screenshot capture, brand renders
design-spec.md           brand rules, the story and why the page is built the way it is
research-notes.md        what other AI agent sites do, with sources
```

The page reads fully without JavaScript (light theme, the Chat picture in the mode switch, the
download buttons on the release page); the script adds the theme
switch, the rise animation, the tour player, the mode switch, the share sheet and the release
lookup. Every motion stops under `prefers-reduced-motion`; the tour then stays on its first frame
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
- **Terminal** (`terminal-*.webp`, and `docs/images/terminal*.webp` for the README) — the real
  terminal client and runtime in a pseudo-terminal, on an invented project with a real bug; only the
  model's words are scripted. `tools/capture-terminal.mjs` writes all of them.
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
npm run build && npm run tui:build                                   # once, for the terminal
node marketing/mokun_website/tools/capture-terminal.mjs              # the terminal's pictures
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

| Claim                                   | Source                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------- |
| Context read from the server            | `packages/runtime/src/models/context-window-discovery.ts`               |
| Smaller models guided closer            | `models/model-runtime-profile.ts`, `agent/policy/harness-strictness.ts` |
| Strict tool schemas, JSON envelope      | `provider/strict-tools.ts`, `orchestrator/structured-tool-mode.ts`      |
| Sampling from model cards               | `packages/runtime/src/models/sampling-policy.ts`                        |
| Bundled small models (names)            | `scripts/*-pin.json` (embedding, reranker, OCR, whisper, speech)        |
| Apache 2.0                              | `LICENSE`, `package.json`                                               |
| 28 provider types, ChatGPT plan sign-in | `packages/runtime/src/models/provider-types.ts`                         |
| Done gated on checks                    | `packages/runtime/src/agent/qa-gate.ts`, `agent/evidence/`              |
| Sandbox, no network but package hosts   | `packages/runtime/src/tools/shell-sandbox/`                             |
| Checkpoints and rewind                  | `packages/runtime/src/checkpoints/`                                     |
| 77 connectors                           | `packages/runtime/src/mcp/connector-specs-*.ts`                         |
| 147 design templates                    | the staged design pack (`example.html` per template)                    |
| Local servers found on their own        | `packages/runtime/src/provider/local-server-discovery.ts`               |
| macOS 26 on Apple silicon, iOS 26       | Xcode deployment targets, `docs/Development.md`                         |
| Windows / Linux on x64 and ARM          | `.github/workflows/desktop-apps.yml`                                    |
| Chrome, Edge and Brave                  | `apps/browser-extension/README.md`                                      |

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
4. App Store submission: put `https://mokun.app/app-review.html` into App Store Connect → App
   Review Information → Notes, together with the cloud provider and a test key with a small spending
   limit (the key goes only into those notes, never onto the page), and attach a short screen
   recording of pairing and a chat. Google Play gets `https://mokun.app/play-review.html` the same way
   (`packages/android-gui/store/PLAY-STORE.md`). Check the pages' steps against the release you submit
   with.
5. When the iPhone app is in the App Store, put its link on the page and into the website privacy
   section that says "once it is offered" (German: "sobald er angeboten wird").
