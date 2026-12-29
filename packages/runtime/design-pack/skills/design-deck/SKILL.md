---
name: design-deck
description: Design project skill for HTML slide decks — a 16:9 deck in one HTML file on the Mokun deck stage, built from the project's template and design system.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Slide deck

The output is a **slide deck as one HTML file** that the preview shows live beside the chat; the user presents it full screen and the preview exports it as PDF. When your workspace context has a project line (a Design project), it names the template, if any; the project's design system, when it has one, is used in
full as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography-hierarchy.md`, `references/craft/color.md` — deeper craft notes.
- `references/deck-stage.html` — the Mokun deck stage as the starter of every deck: the opening of a complete page with the stage style and script, copied once with `read_skill_file`.
- `references/deck-craft.md` — deck architecture, slide types, scale and rhythm. Read it before the first draft.
- `references/motion.md` — rhythm, easing and the pitfalls that break animations.
- `references/device-frames.html` — iPhone, Android, macOS and browser window frames to show a screen in context; never draw a frame by hand.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/theme-presets.md` — ten small ready-made palettes when the project has no design system.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/tweaks.md` — the 2–6 controls (density, accent, layout variant, motion…) the page declares for the user to turn; the Design tab's Change panel shows one control for each under Controls, elsewhere they stay the page's declared choices.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md` (the full catalogue: `references/craft/anti-ai-slop.md`), `references/critique.md` — defaults to avoid, the review rubric.

## Templates

When the chat has a project line that names a template (a Design project), read its `templates/<id>/GUIDE.md`. The page `artifacts/<id>/<id>.html` is already
the template's example, with its assets beside it: build on it — edit it in place with `workspace_replace` (rename the
folder with `workspace_move` if you want another name), and never retype or recreate it, nor copy GUIDE.md or a second
copy of the example into `artifacts/`. Only when that page is not in this chat's `artifacts/` (a later chat of the
design), start the page as a copy of the example: `read_skill_file` with `path` the example file (or the template's
folder: its example page becomes the named file, the assets sit beside it, GUIDE.md stays behind) and `to`
`artifacts/<id>/<id>.html` — byte for byte, no tokens, so even a 500 KB example is no problem. Read the parts you
change from the page.
Without one, start from the template that fits the brief — or from scratch when none does:

- `templates/html-ppt-zhangzara-monochrome` — Monochrome ledger: ivory paper, near-black ink and hairline rules — a typeset research brief, dense and calm.
- `templates/html-ppt-zhangzara-soft-editorial` — Soft editorial: warm paper, a literary serif and pastel accents — an unhurried, elegant consulting deck.
- `templates/html-ppt-zhangzara-blue-professional` — Blue professional: cream ground, electric-blue accent and a confident grotesque — a modern business review.
- `templates/html-ppt-pitch-deck` — Demo-day pitch: white canvas, a soft gradient orb and bold sans headlines — a startup pitch that lands by slide three.
- `templates/simple-deck` — Simple operating review: warm off-white, one terracotta accent and plain sans type — the quiet default deck.
- `templates/kami-deck` — Kami paper: warm parchment, ink-blue accent and a reading serif — a print-grade academic or lab deck.
- `templates/html-ppt-product-launch` — Product launch: dark and light slides with one hot accent — a sales or launch deck with momentum.
- `templates/html-ppt-course-module` — Course module: warm white, a serif headline and teal and orange accents — a training or workshop deck.
- `templates/html-ppt-knowledge-arch-blueprint` — Blueprint retro: warm sand ground, a brick-red accent and bordered option cards — a decision deck for engineering.
- `templates/html-ppt-taste-editorial` — Editorial minimal: cream paper, Instrument Serif display and hairline rules — a quiet, literary memo deck.
- `templates/html-ppt-taste-brutalist` — Telemetry terminal: charcoal CRT ground, white phosphor mono and hazard red — dense, tactical and loud.
- `templates/html-ppt-zhangzara-bold-poster` — Bold poster: white ground, a fat display script and signal red — each slide lands like a magazine cover.
- `templates/html-ppt-zhangzara-cobalt-grid` — Cobalt grid: cream paper, cobalt ink and a hairline grid — a serious design-bulletin look.
- `templates/html-ppt-midnight-gradient` — Obsidian gradient: obsidian black, a violet-to-blue gradient headline and soft glass cards — an executive AI brief.
- `templates/html-ppt-presenter-mode-reveal` — Live demo: dark navy, blue-violet gradient words and keyboard hints — a deck to drive a live product demo.
- `templates/html-ppt-tech-sharing` — Tech talk: dark slate with gradient headline words — an engineering tech-sharing session.
- `templates/html-ppt-testing-safety-alert` — Safety alert: warm white with alarm-red rules and struck-through claims — a governance or risk briefing.
- `templates/html-ppt-weekly-report` — Weekly review: clean white, blue highlights and line-item lists — a weekly growth or metrics review.
- `templates/html-ppt-pastel-cards` — Pastel cards: cream ground, a large serif headline and soft pastel cards — a personal talk or manifesto.
- `templates/html-ppt-white-editorial` — White editorial: bright white, a rainbow top rule and gradient highlight words — a crisp promotion or case deck.
- `templates/html-ppt-zhangzara-8-bit-orbit` — 8-bit orbit: deep navy, a pixel grid and neon arcade colors — a playful story deck.
- `templates/html-ppt-zhangzara-biennale-yellow` — Biennale yellow: bone paper, a sun-yellow field and a navy serif — a curated exhibition deck.
- `templates/html-ppt-zhangzara-block-frame` — Block frame: cream with thick black frames, flat neon blocks and stickers — a neo-brutalist working deck.
- `templates/html-ppt-zhangzara-broadside` — Broadside: orange and black poster slides with a giant lower-case grotesk — a launch announcement.
- `templates/html-ppt-zhangzara-capsule` — Capsule: off-white with floating pill capsules and a Bodoni headline — a personal review deck.
- `templates/html-ppt-zhangzara-cartesian` — Cartesian: warm grey paper, Playfair serif and quiet charts — an academic thesis defense.
- `templates/html-ppt-zhangzara-coral` — Coral campaign: coral, cream and black with a zig-zag motif and Bebas headlines — a growth campaign playbook.
- `templates/html-ppt-zhangzara-creative-mode` — Creative mode: cream, a green block and pink / orange stickers — a visual identity presentation.
- `templates/html-ppt-zhangzara-daisy-days` — Daisy days: cream with doodled daisies and rounded pastel cards — a friendly workshop deck.
- `templates/html-ppt-zhangzara-editorial-tri-tone` — Editorial tri-tone: pink, burgundy and butter with pill tags and an italic serif — a magazine-style system deck.
- `templates/html-ppt-zhangzara-grove` — Grove: forest green, a light serif and italic accents — a calm policy brief.
- `templates/html-ppt-zhangzara-long-table` — Long table: warm paper, one brick-red ink and a giant italic figure — a finance model presentation.
- `templates/html-ppt-zhangzara-mat` — Mat: deep green and cream with a bold sans and stat cards — a consulting-style final deck.
- `templates/html-ppt-zhangzara-neo-grid-bold` — Neo grid: grey grid, black blocks and acid-lime panels — a bold portfolio narrative.
- `templates/html-ppt-zhangzara-peoples-platform` — People's platform: royal blue, orange slab type and a marker scrawl — a civic campaign deck.
- `templates/html-ppt-zhangzara-pin-and-paper` — Pin and paper: lemon paper, drawn safety pins and handwriting — a field-study defense deck.
- `templates/html-ppt-zhangzara-pink-script` — Pink script: black with hot-pink script italics — a photo-essay or story deck.
- `templates/html-ppt-zhangzara-playful` — Playful coach: warm apricot, a wide display grotesk and drawn blobs — a training session deck.
- `templates/html-ppt-zhangzara-raw-grid` — Raw grid: white, black rules and pastel fields — a raw editorial case-study deck.
- `templates/html-ppt-zhangzara-retro-windows` — Retro windows: grey desktop and Windows-95 dialogs with pixel type — a security awareness training.
- `templates/html-ppt-zhangzara-retro-zine` — Retro zine: kraft paper, green ink and Bebas capitals — a neighborhood zine story.
- `templates/html-ppt-zhangzara-sakura-chroma` — Sakura chroma: warm paper, rainbow stripes and a heavy condensed sans — a travel photo essay.
- `templates/html-ppt-zhangzara-scatterbrain` — Scatterbrain: cork board, sticky notes and taped cards — a graduation project pitch.
- `templates/html-ppt-zhangzara-signal` — Signal: midnight navy and paper slides with a serif statement — a strategy decision memo.
- `templates/html-ppt-zhangzara-stencil-tablet` — Stencil tablet: bone paper, stencil capitals and bold color tablets — a compliance review.
- `templates/html-ppt-zhangzara-studio` — Studio: charcoal and signal yellow with heavy capitals — a creative studio portfolio and rates deck.
- `templates/html-ppt-zhangzara-vellum` — Vellum: indigo ground with a golden serif — a humanities lecture.
- `templates/ib-pitch-book` — Pitch book: ivory pages, a red serif and dense banker tables — an investment-banking pitch book.
- `templates/weekly-update` — Metrics stand-up: dark violet-black, one big number and a yellow highlight — a weekly metrics update.
- `templates/editorial-burgundy-principles-template` — Burgundy principles: burgundy, blush and muted gold — a studio manifesto with principle cards.
- `templates/swiss-user-research-video-template` — Research synthesis: warm paper, thin grotesk and grey donut segments — a calm user-research story.
- `templates/html-ppt-retro-quarterly-review` — Retro quarterly: cobalt blue, cream and orange slab type — a high-impact quarterly review.
- `templates/ppt-keynote` — Keynote cards: warm gradient covers and clean white cards — Keynote-style product slides.
- `templates/deck-swiss-international` — Swiss international: international Klein Blue, white grotesk type and a strict grid — International Style slides.
- `templates/deck-guizang-editorial` — Ink editorial: black ink and warm paper with a large serif — an e-ink magazine deck.
- `templates/deck-museum` — Museum deck: black and ivory with a vermilion accent and a big serif — a museum-style story deck.
- `templates/deck-consumer` — Consumer deck: deep navy with peach-to-coral gradient cards — a bright consumer pitch.
- `templates/deck-metrics` — Minimal metrics deck: light grey, ink and electric blue — a calm investor update.
- `templates/deck-editorial-serif` — Editorial serif deck: cream, ink and deep chestnut in an editorial serif — a fundraising narrative.

## Before you build

When the brief leaves open who the deck is for, its tone or its structure, ask those decisions
once with `request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options
each — before writing anything. A brief that already answers them goes straight to building; never
ask in prose and never ask twice. A deck about a real company or product starts with
`references/brand-and-facts.md`.

## Build

1. Read `references/deck-craft.md`, and the template's guide and example when there is one.
   Outline first: one idea per slide, a title that states the point, 8–15 slides unless the user
   asks otherwise. For five slides or more, show the two most different slides first.
2. Every deck runs on the **Mokun deck stage**, and its file is the deck's starter: copy it once with
   `read_skill_file` (`path` `references/deck-stage.html`, `to` `artifacts/<short-name>/<short-name>.html`)
   — never retype the stage. It scales the 1920×1080 canvas to the window, handles keyboard, click
   and `#3` addresses, shows every slide without script and prints one slide per landscape page.
   Template examples already use it. Do not add navigation, hash or print code of your own, and
   never load a stage or navigation script from a file.
3. Replace the starter's `<title>` with the deck's name with `workspace_replace`, and add the deck's
   own `<link>` / `<style>` (fonts, tokens, slide styles) right before `</head>` the same way. Then
   add the slides with `workspace_append`, a few at a time as direct children of the open
   `<div data-deck>` — one `<section data-slide>` per slide, a design-system component's snippet via
   `from`. The last append closes `</div></body></html>`.
4. Size on the 1920×1080 canvas in `px`; body text at least 24 px. Use the design system's
   tokens (`references/page-tokens.md`); at most two type families.
5. Speaker notes: give every slide short notes for the presenter — one to three sentences in the deck's language: what to say, the number to stress, the transition — as `<aside data-notes>…</aside>` inside the slide section. The stage never shows or prints them; the Design tab's presenter view reads them. Notes add what the slide does not say, never repeat its text.
6. Charts and tables: real data from the user or the conversation only. Declare every chart's data in its `data-mokun-chart` block (`references/deck-craft.md`) so the PowerPoint export keeps it editable, and write a data table as a plain `<table>` of text cells (same file) so it exports as a native table.
7. A design system from a PowerPoint template (the notice lists its slide layouts): declare each slide's layout with `data-layout="<name as listed>"`, place its content in that layout's placeholder boxes, give the title, footer, date and slide number `data-ph` (`title`, `ftr`, `dt`, `sldNum`) so they become the layout's own placeholders, and mark every other element that only rebuilds the layout's chrome (logo, rules, background) with `data-layout-part` — see "A company PowerPoint template" in `references/deck-craft.md`.
8. A design system with components (the notice lists them): plan each slide as the closest
   component first, by its title, section and contents; view its picture and read its snippet
   before writing; copy the snippet with `workspace_append` `from` and fill only its content
   (text, numbers, image slots, and each `icon…` slot with the file path of a fitting icon from the
   system's `icons.json`) in the same call with `slots`, keeping its `data-component` attributes. Never retype a snippet. Add no
   box, card, fill, shadow or icon treatment that no component shows: the system's look wins over
   the general deck craft — see "A design system with components" in `references/deck-craft.md`.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new folder for a variant.

## Edit

Comments, picked elements and follow-ups change one slide or one element: use `artifact action=patch` or
`workspace_replace` with a unique snippet of that slide. Rewrite the whole file only when the user
asks for a new direction. Never edit the stage blocks.

## Check before you finish

After each write, read the render check line in the conversation: a blank first screen or a
script error means the deck does not show — fix that first. Then follow
`references/verification.md` (one `workspace_browser_verify` call with `screenshot: true` shows every slide as numbered contact sheets; count the tiles), run
`references/critique.md` with deck weighting (hierarchy and function first), fix what is cheap,
and reply briefly: slide count, placeholders still open, and 2–3 concrete next steps.
