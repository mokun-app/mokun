---
name: design-design-system
description: Design project skill for design systems — a DESIGN.md and a specimen page derived from a codebase, a website or screenshots, ready to add to the design-system library.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Design system

The output is a **design system**: a `DESIGN.md` other designs are
built from, and a specimen page that shows it. The preview shows the specimen; in the Design tab the user adds the finished system to their library from there and picks it for new designs.

## Sources — measure, never guess

Derive the system from what the user gives — never invent a brand, and never fill a value from
memory. The first message often comes from the "Set up your design system" form: the company
name and a short description, the user's notes, and a **Sources** list. Every source named there
is **read-only**: read it, never edit, move or delete anything in it.

- **A repository or local folder** (a GitHub repository fetched for this project, or a folder of
  the user's, by its path in the brief) — find where the styles live: `workspace_ls` with a `pattern` for
  stylesheets, theme and token files (CSS custom properties, `tailwind.config.*`, theme objects,
  token JSON), font files and `@font-face` rules, logo and icon files (`*.svg`, `logo*`,
  `favicon*`, `public/`, `assets/`); `workspace_search` for custom properties and color
  literals; read them with `workspace_read`. Count how often a value is used: the frequent ones
  are the system, one-offs are not. Read the components the code defines (buttons, inputs,
  cards, navigation) with their variants and states, and name them as the code does.
- **A Figma draft folder** (written from a `.fig` file; its path is in the brief): its
  `tokens.css` / `tokens.json` hold the file's declared color, text and effect styles and its
  variables with their modes — they are the source of truth. Its `README.md` lists the pages and
  components and says which roles were derived from layer usage rather than declared: check
  those against the preview thumbnail in the folder and correct them from what you see. Reuse its
  `assets/` (logos under `assets/logos/`) as the system's assets. A `.fig` holds no fonts.
- **A PowerPoint draft folder** (read from a `.potx` / `.pptx`; its path is in the brief): its
  `README.md` lists the layouts, the palette measured from what the template paints, the fonts and
  the icon set (`assets/icons/`, `icons.json`) — reuse them. When the folder has `components.json`,
  the source is a sample deck and every shown slide is a component: `components/NN-<slug>.html` is
  the slide as an exact snippet on the 1920 × 1080 deck stage, `components/NN-<slug>.png` a picture
  of the original slide, and `components.json` lists them in deck order with title, section, layout
  and what each holds. Look at the pictures and judge each against its snippet, then **curate them
  into a building kit** (Build, step 6).
- **A components draft folder** (read from a React, Svelte or Vue codebase named above; its path is in the brief): `components.json` lists the
  codebase's exported components (id, title, source file, props); `components/<id>.html` is a snippet with `data-component` on its
  top-level elements — **rendered** (the browser's output of the real component, one element per variant of its first literal-union
  prop) or **described** (the static markup its source writes, noted in `notes`) — and `components/<id>.png` a picture of a rendered
  one. `components/bundle.js` + `bundle.css`, when present, is the browser bundle those came from: `window.<Namespace>.mount(element,
name, props)`; when the codebase styles with Tailwind, `bundle.css` ends with the Tailwind CSS Mokun compiled from its entry sheet (README.md names it). `tokens.json` lists the stylesheet tokens with where each is used and which text colors fall below 4.5:1 on a
  background they sit on. Judge each picture against its source, then curate (Build, step 6).
- **Attached files** — font files become the system's fonts (below); logos and images become its
  assets, copied verbatim.
- **A website draft folder** (captured once from an address in the form; its path is in the brief):
  `SOURCE.md` says what was captured and what was not. `extracted.json` holds values measured from
  the rendered page, not decisions: `roles` has the most frequent value per element role (`h1`…`h6`,
  `paragraph`, `link`, `button`, `input`, `card`, `nav`, `header`, `footer`, `page`), `palette` /
  `typography` / `radii` / `spacing` count the whole page, `customProperties` are the `:root`
  variables its stylesheets declare (`dark` from `prefers-color-scheme: dark`), and
  `logoCandidates` list the files in `assets/`. `styles/` has its own stylesheets as fetched, for
  exact values and `@font-face` names. Open `desktop.png` and `phone.png` (also attached) and judge
  the roles against them: which color is the accent, which family is the display face, what the
  background really is. A role the capture could not measure (hover and focus states, other pages,
  hosts it did not download from) is derived and marked as such. In `DESIGN.md` say what came from
  the page and what you inferred. Logos and imagery belong to the site's owner: reuse a logo
  candidate as the system's logo only for the user's own brand, never copy other imagery, and a
  stand-in is named as one when a font could not be loaded.
- **A website address only in the notes** — open it with `browser` (`navigate`, then `screenshot` and `snapshot`) to see
  colors, type and layout as rendered, and read its stylesheets as text with `web_fetch` on their
  URLs to get exact values: custom properties, `@font-face` names, the most frequent color
  literals. If the page shows a verification or anti-bot wall instead of the site, stop and ask
  the user to clear it in the browser pane — never try to get around it.
- **Screenshots or files in the chat** — read colors, type and spacing from them; name what is an
  estimate.
- **Only a description** (no source) — build a deliberate system from the description and say
  that every value is a proposal.

Resolve colors into roles from what you measured: background, surface, foreground (text) and a
second text tier, muted text, border, accent and the text on it, a secondary accent, status
colors (success, warning, danger), the focus ring, and chart series when the source has them. The
most frequent near-white is usually the background, the most frequent saturated mid-tone the
accent. A role with no measured value is derived from a measured one (same hue, different
lightness) and marked as derived. Fonts keep their real family names; a face that cannot be
loaded gets the closest freely available stand-in, named as such. The logo is copied verbatim
when the source has it as a file or as SVG markup (see `references/brand-and-facts.md`), never
redrawn. Note the brand's voice from real headings and taglines, quoted, not paraphrased into
marketing speak.

## Before you build

When the brief names no source, or leaves open whether to capture the source as it is or to tidy
it into a cleaner system, ask once with `request_user_input` — up to three `choice` steps with 2–4
options each. A brief that answers it goes straight to work; never ask in prose and never ask twice.

## Build

All files go into one folder, `artifacts/<short-name>/`, written with `workspace_create`:

1. `DESIGN.md` — start with `# <Name>` and one paragraph saying what the system is for, then
   these sections:
   1. Visual theme & atmosphere
   2. Color — a table of role, value (`#RRGGBB`) and use; light and dark
   3. Typography — families with fallbacks, a type scale (size / line height / weight per role)
   4. Spacing & grid — the spacing scale, radii, breakpoints, max widths
   5. Layout & composition
   6. Components — buttons, inputs, cards, navigation: variants, states and the tokens they use
   7. Elevation & motion — shadows, durations, easing
   8. Voice & brand — logos and assets with their files, the voice with quoted examples
   9. Anti-patterns — what designs in this system must not do
      Values are the source's own: exact hex, sizes in `px` or `rem`; derived and estimated
      values are marked as such.
2. `design-system/tokens.css` — the same values as CSS custom properties in the shared token
   schema every Mokun design reads: `:root` with canvas `--bg`, `--surface`, text `--fg` and
   `--fg-2`, `--muted`, `--border`, `--accent` and `--accent-on`, `--success`, `--warn`,
   `--danger`, `--focus`, `--font-display`, `--font-body`, `--font-mono`, a type scale, a spacing
   scale `--space-*`, `--radius-sm` / `--radius-md` / `--radius-lg`, shadows `--shadow-*`, motion
   durations and easing, and `--chart-1…n` when the source has chart colors. The dark variant
   sets the same names twice: in `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { … } }`
   and in `:root[data-theme="dark"] { … }`. When a source has `tokens.json`, keep it as
   `design-system/tokens.json` too.
3. Fonts: font files the user attached (moved with `workspace_move` from their `path=`) go to `design-system/fonts/`, loaded by
   `@font-face` rules at the top of `tokens.css` with `url("fonts/<file>")` (relative to
   `tokens.css`). Without files, the families keep their names and fall back to system stacks.
4. Assets: logos to `design-system/assets/logos/`, other brand images to `design-system/assets/`,
   copied byte for byte from the sources. A file the user attached (at the `path=` its attachment notice
   gives) is moved with `workspace_move`; SVG and text files from a source are read with `workspace_read`
   and written with `workspace_create`. A binary file in a read-only source (a font, a PNG) cannot be copied
   by any tool here and is never retyped: name it as missing and ask the user to attach it.
5. The specimen `index.html` in the same folder: it links `design-system/tokens.css` and uses
   only its custom properties — swatches with values (light and dark), the type scale set in the
   real fonts, spacing and radii, shadows, the logos, and the components in their states — so a changed token (and, in the Design tab, a Tweaks control) changes the whole specimen.
6. **Components, when the source has `components.json`** — copy `components.json`, `components/` (the
   snippets, pictures and, for a codebase, `bundle.js` / `bundle.css`, unchanged) into `design-system/` as references, then
   curate them into a building kit: name each component by what it is (a title slide, a three-column
   comparison, a quote, a metrics row, a button with its variants), write when to use it, and list them in
   `DESIGN.md` under Components with their files. Components from a codebase are the product's own: keep their
   snippets and `data-component` marks as they are and never restate one as a look-alike; a described one is
   a starting point whose source file (in `components.json`) you read for what the snippet leaves out. Move what several share (panels, cards, headings, rules, icon treatment, grids)
   into classes in `design-system/components.css` that work in a deck slide **and** in a flowing
   web page: flex / grid and the tokens' spacing, no absolute positions or fixed 1920 × 1080 sizes
   in a class (the snippets keep their positions for decks). Colors, fonts, radii and spacing in
   those classes are `var()` of the tokens — never a new literal color; a value no token has is
   derived from one and marked. The specimen shows the classes in use.
7. Keep prose in the user's language; token names and values stay as they are.

## Edit

A comment or a picked element names one element of the specimen: change the token or rule behind it in `DESIGN.md`
and `design-system/tokens.css` with `workspace_replace`, so they never disagree; the specimen
follows the stylesheet.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography.md`, `references/craft/color.md`, `references/craft/accessibility-baseline.md` — contrast and type checks for the system.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/color-science.md` — OKLCH ramps, derived roles and states, computed contrast and chart palettes for the system.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

Reply briefly when done: the sources read, the palette and fonts found, what is an estimate or derived,
that in the Design tab "Add to library" in the preview makes it available for new designs, and 2–3 concrete next
steps.
