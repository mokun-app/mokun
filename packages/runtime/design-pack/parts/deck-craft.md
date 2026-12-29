# Deck craft

How a Mokun deck is built and what makes one read as designed rather than generated.

## Architecture: one file on the Mokun deck stage

- One HTML file per deck, started from the stage file `references/deck-stage.html`: the opening of
  a complete page (head, the stage style and script, `<body>`, an open `<div data-deck>`). Copy it
  once with `read_skill_file` (`path` `references/deck-stage.html`, `to`
  `artifacts/<short-name>/<short-name>.html`) — never retype the stage. Set the `<title>` (and add
  the deck's own `<link>` / `<style>` before `</head>`) with `workspace_replace`, then add one
  `<section data-slide>` per slide with `workspace_append` as direct children of the stage, in
  order. The last append closes `</div></body></html>`. Every template example already runs on this
  stage.
- The canvas is 1920×1080. Size everything in `px` on that canvas (or `cqw` / `cqh`); never
  `vw` / `vh` and never viewport media queries — the window size says nothing about the slide.
- Put a slide's layout (flex, grid) on the section or an inner wrapper as you like: the stage
  hides and shows slides by visibility, so a `display` rule cannot break navigation.
- No external files: no `<script src="…">` of your own, no local stylesheets. Fonts and
  libraries only from the usual font and library CDNs.
- The deck must work in three modes the stage provides: presented (scaled, keyboard and click),
  without script (every slide one below the other) and printed (one slide per landscape page).
  Do not add your own navigation, hash handling or print rules.
- Give every new slide an opaque `data-slide-id="…"`, unique in the deck; keep it through edits and
  reordering, never reuse or renumber it.
- Speaker notes: `<aside data-notes>…</aside>` inside the slide — hidden on screen and in print.
- A slide number (also one in a kicker such as "02 · Market") is never plain text: put the digits
  in `<span data-slide-number>02</span>` and the stage keeps them current when slides are moved,
  added or deleted.

## Before the whole deck: a two-slide showcase

For decks of five slides or more, first build the two most different slides (for example the
cover and a dense content or data slide), show them, and only then write the rest on the same
grammar. A wrong direction then costs two slides, not fifteen. Skip the showcase when the user
asked for the whole deck in one go or the template already fixes the grammar.

## State the system once

Before writing slides, decide and say in one or two lines: background colors (at most two, plus
one for section breaks), the display and body families, how section dividers look, and how
images and charts sit on a slide. Then hold to it on every slide.

## Slide types — at most 4–5 per deck

Cover (huge title, subtitle, author / date) · section divider (number + title on a color) ·
content (title that states the point + 1–3 points) · data (one big number or one chart with a
one-line caption) · image (full-bleed, small caption) · quote (one sentence, lots of space) ·
comparison (two columns: before / after, problem / solution) · closer (one action).

## Scale on a 1920×1080 canvas

- Body text at least 24 px (ideal 28–36), titles 60–120 px, hero type 160–240 px.
- A slide is read from across a room: if text needs to be under 24 px, it belongs in the notes or
  in a document, not on the slide.
- Titles state the point ("Churn halved after onboarding v2"), not the topic ("Churn").

## Rhythm and breathing

- Vary on purpose: mostly light slides with an occasional colored divider or dark slide; a few
  dense slides between open ones; one or two moments of giant type.
- Rotate the visual lead from slide to slide — big type, a number, a chart, an image placeholder,
  a diagram, a comparison — instead of "title + bullets + picture" fifteen times.
- On dense slides, make the two or three things you talk about large and push the rest back
  (smaller, muted). Whitespace that feels slightly too generous is about right.
- One idea per slide, 8–15 slides unless the user asks otherwise.

## Charts: declare their data

When a slide shows a chart, give its element `data-mokun-chart` and put its data in one JSON block
inside that element. Draw the chart however the slide wants (SVG, canvas, a library); the block is
what lets the PowerPoint export write a native chart whose data the user can edit, with the
colors and fonts the slide shows. A chart without a block exports as a picture.

```html
<div class="chart" data-mokun-chart>
  <!-- the drawing -->
  <script type="application/json" data-mokun-chart-data>
    {
      "kind": "bar",
      "categories": ["Nord", "Süd", "Ost"],
      "series": [
        { "name": "Plan", "values": [4, 6, 5], "color": "#2f6fed" },
        { "name": "Ist", "values": [3, 7, 5.5] }
      ],
      "unit": "Mio",
      "axis": { "min": 0, "max": 10, "title": "Umsatz" },
      "legend": "bottom",
      "labels": true
    }
  </script>
</div>
```

- `kind`: `bar` or `column` (vertical bars; `"horizontal":true` lays them down), `line`, `area`,
  `pie`, `doughnut`, `scatter`. `stacked` / `percent` (booleans) stack bars; `stacked` stacks areas.
- `categories` and every series' `values` have the same length (at most 60 categories, 12 series);
  a scatter series gives `x` and `values` of one length, the same `x` in every series. `pie` and
  `doughnut` take one series; their slice colors go in `colors`.
- Optional: `color` on a series (any CSS color, a `var(--accent)` included; one without a color
  gets a shade of the chart's text color), `unit` ("%", "€", "h"), `axis` (`min`, `max`, `title`,
  `grid`: the color of the gridlines — none is drawn without it), `legend` (`true`, `false`, or
  `top` / `right` / `bottom` / `left`), `labels` (show the values), `title` (the chart's name for
  screen readers; the slide draws its own). The chart's text takes the font, size and color of
  the first text the drawing shows.
- Declare exactly what the slide draws — the same numbers, the same order. To place one block away
  from its chart, give the block an `id` and the element `data-mokun-chart="<id>"`.
- A chart stays a picture when its block is missing or breaks a rule (lengths, a non-number, an
  unknown kind), or when the element or something around it is rotated, translucent or filtered —
  check the JSON and keep those off the chart.

## Tables: plain markup exports as a native table

A data table written as a plain `<table>` (rows of `<td>` / `<th>`, with `colspan` / `rowspan` as
needed) is written into the PowerPoint export as a native table the user can edit, with the
slide's fonts, fills, borders, padding and alignment. It stays text boxes and pictures when a cell
holds more than text (an image, an icon font, a nested table, a badge with its own background),
when the table or a cell has a gradient, rounded corners, a shadow, dashed or dotted borders or
`border-spacing`, or when a parent that is rotated, translucent, filtered or clipped
(`overflow: hidden`) changes how it looks. Keep those off a table that should stay editable and
put them around it.

## A company PowerPoint template: declare layouts and chrome

When the design-system notice says the system comes from an Office template (the project holds
`design-system/office-template.json`), the deck follows the template's slide layouts and states
that in its markup, so the PowerPoint export can put each slide on the template's own layout.

- **Layout per slide.** Pick the layout from the notice's list and declare it on the section:
  `<section data-slide data-layout="Title Slide">`. Write the name exactly as the list gives it.
  A slide that fits no layout gets no `data-layout`; never invent a name.
- **Look before you place.** For each layout you use, view its picture (the notice names the
  file) and read its entry in `office-template.json`: the picture shows the chrome, the entry
  the placeholders (`type`, `name`, and `x` `y` `w` `h` in percent of the slide).
- **Content goes in the placeholder boxes.** On the 1920×1080 canvas a box is
  `left = x × 19.2px`, `top = y × 10.8px`, `width = w × 19.2px`, `height = h × 10.8px`. Put the
  title in the title placeholder's box, body text in the body box, a picture in the picture box,
  with `position: absolute` (or a grid with the same geometry) inside the section. Text fits its
  box. A layout without a placeholder for something the slide needs gets that content in free
  space the layout leaves open.
- **Rebuild the chrome with the system's assets.** Logo, footer rule, background shapes and
  background image that the layout or its master paint are drawn again in the HTML (the logo and
  images from the notice's `design-system/assets/…` paths, never redrawn) so the preview looks
  like the layout picture. Put the background on a child `<div>` that fills the section, not on
  the section itself.
- **Mark every rebuilt piece of pure chrome `data-layout-part`** on its outermost element (the
  wrapper, the `<img>`, the rule, the background `<div>`, the logo). The export leaves a marked
  element out because the template's master already paints it. Mark only what the layout picture
  shows in that place and look; the slide's own text, charts, tables and pictures are content and
  stay unmarked, and so does anything you add that the layout does not show.
- **Title, footer, date and slide number are placeholders, declared with `data-ph`.** Give the
  slide's title `data-ph="title"` (`ctrTitle` and `subTitle` on a title layout), and the footer,
  date and slide number `data-ph="ftr"`, `data-ph="dt"` and `data-ph="sldNum"` instead of
  `data-layout-part`. Position each in the layout's placeholder box from `office-template.json`
  and write its text yourself (the footer words, the date, the slide's number — the digits in a
  `data-slide-number` element). The export then
  writes it as that placeholder of the layout: PowerPoint sees the slide's title, the footer
  and the number stay editable in Header & Footer, and a placeholder is never left out as chrome,
  even inside a `data-layout-part` wrapper. A layout with several placeholders of one type
  (two body columns) takes `data-ph-idx` with the `idx` the entry lists. A body placeholder holds
  its paragraphs or one list. Declare each type once per slide. A layout that has a slide-number
  placeholder gives every slide on it a number whether you declare one or not, so declare it only
  to place it or set its look. A layout's picture placeholder is declared the same way, `data-ph="pic"`
  (with `data-ph-idx` where the layout has several) on the `<img>` that fills it or on an empty
  `data-image-slot` box that waits for a photo; on a layout without one, the image stays a plain
  picture and the empty box is left out.
- **Components.** When the notice says the system has components (`components.json`: slide
  compositions with exact geometry, grouped by section), build slides from them: pick the
  component closest to the slide's job (look at its picture and read its `contains`), copy its
  HTML snippet into a slide, keep its geometry, classes, `data-layout` and `data-layout-part`
  markers, and replace its content — text, numbers, rows, an image in its image slot (an empty
  `data-image-slot` box). Several components may make one deck; do not redraw what a component
  already composes. A slide none of them fits is built from the layout as above, in the same look.
- **Slide ratio.** The deck stage canvas stays 1920×1080 (16:9). A template with another ratio
  (the notice says so) keeps the percent geometry on that canvas; keep logos and pictures at
  their natural aspect ratio.

```html
<section data-slide data-layout="Title and Content">
  <div data-layout-part class="bg"></div>
  <img data-layout-part src="design-system/assets/logo.svg" alt="" class="logo" />
  <h2 data-ph="title" class="ph-title">Churn halved after onboarding v2</h2>
  <ul data-ph="body" data-ph-idx="1" class="ph-body">
    <li>Activation up 18 %</li>
    <li>Support tickets down by a third</li>
  </ul>
  <p data-ph="ftr" class="ph-footer">Customer Success review</p>
  <aside data-notes>…</aside>
</section>
```

## A design system with components: build from the kit

When the design-system notice lists components (slide compositions with exact geometry, grouped
by section), the components are the system's look and the general craft above only fills what
they leave open.

- **Pick before you draw.** Plan the deck as a sequence of components: for each slide choose the
  closest one first, by its title, its section and what it holds (icons, a table, a chart,
  pictures). Several components make one deck.
- **Look, then copy.** View the component's picture and read its snippet before writing the
  slide, then add the slide with one call, `workspace_append {path: deck, from: snippet, slots}`:
  the copy arrives byte for byte with the slots you name filled, so never retype a snippet. The
  content elements of a snippet carry a unique `data-slot` (`t…` a paragraph of text, `img…` a
  picture or empty image slot, `icon…` an icon, `tbl…` a table, `chart…` a chart's data); a value
  replaces all that is inside the element, so write the `<br>` / `<span …>` markup you keep into
  it. An `<img>` takes its file as the value and an `icon…` box, which keeps its colour, takes an
  icon file path from the system's `icons.json`, e.g. `design-system/assets/icons/<name>.svg`. A slot you
  do not need gets `""`. Later corrections use `workspace_replace` as usual, and a box that would
  stay visible empty is cut out whole that way. Start from the copied stage file and append each
  slide to it.
  Keep the snippet's geometry and classes, and keep the `data-component` attributes on the slide
  and its top-level elements — they tell the page check which components the deck took.
- **The system's look wins.** Add no visual vocabulary that no component picture shows: boxes,
  cards, rounded panels, fills, shadows, borders or icon treatments. If the components set text
  in open columns on white with large accent bands, the deck does the same; wrapping content in
  cards because decks usually have them is the generic look the system exists to replace. A
  slide no component fits is composed from the elements of the closest one, in the same look.
- **Icons come from the set.** When the system has an icon set, take every icon from it (a copied
  snippet's `icon…` slot takes the file, anywhere else inline its SVG); draw none, mix in no icon font, and put none in a filled circle or badge unless
  a component shows that. Names often say nothing about the drawing: look at the icon sheet the
  notice names, choose each icon by how it looks, then use the chosen icon's file as it is.

## Check every slide

One call shows the whole deck: `workspace_browser_verify` with `html_path` set to the deck and
`screenshot: true` returns numbered contact sheets of every slide (12 tiles a sheet, left to right,
top to bottom). Look for: no slide empty, nothing clipped at the canvas edge, one look from slide to
slide, as many tiles as slides. A slide that looks off: the same call with `slide: N` shows that
slide alone (the stage is ready before `seed_evaluate` and the checks run, and
`window.mokunDeck.go(N)` returns N, so it also works as an assertion). Do not step through the deck
with one call per `keyboard` ArrowRight. Text under 24 px is a measurement, not a look: check it with
`evaluate`. Use `references/verification.md` for the other tool checks.
