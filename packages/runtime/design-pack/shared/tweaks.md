# Tweaks — controls the user can turn

The Design tab's Change panel lists them under Controls; elsewhere the declared tweaks are the
page's own choices. The panel builds one control for each tweak **the page declares**, so the
user can try density, accent, hero layout or motion without asking you for another draft. Declare
**2–6 tweaks that matter for this design** whenever the page has such choices (a website, app
mockup, deck, dashboard, document or animation nearly always does). Skip the block on a page with
no real decision to offer; never pad it.

## Declare them

One JSON block in `<head>` (or at the end of `<body>`), exactly this shape:

```html
<script type="application/json" id="mokun-tweaks">
{"tweaks":[
  {"id":"density","label":"Dichte","kind":"range","var":"--density","min":0.8,"max":1.4,"step":0.05},
  {"id":"accent","label":"Akzent","kind":"color","var":"--accent"},
  {"id":"hero","label":"Hero-Layout","kind":"select","attribute":"data-hero",
   "options":[{"label":"Geteilt","value":"split"},{"label":"Zentriert","value":"centered"}]},
  {"id":"corners","label":"Ecken","kind":"toggle","var":"--radius","on":"16px","off":"2px"},
  {"id":"motion","label":"Bewegung","kind":"toggle","attribute":"data-motion","on":"on","off":"off"}
]}
</script>
```

- `label` is what the user reads: write it (and every option label) **in the language the user
  writes in**, short — a few words.
- `id`: starts with a lowercase letter, then lowercase letters, digits, `-` `_` (at most 32
  characters), unique. At most 12 tweaks; options 2–12 per `select`. Two tweaks on the same target
  count as one: the second is left out.
- `kind` and its target:
  - `range` — a number on a custom property: `"var":"--density"`, `min`, `max`, optional `step` and
    `unit` (`"px"`, `"rem"`, `"%"`; the number is written with it).
  - `color` — a custom property holding one color: `"var":"--accent"`.
  - `select` — `options` (`label` + `value`), on a custom property (`value` is the CSS value) or a
    data attribute (`value` is a plain word: letters, digits, `-` `_` `.`).
  - `toggle` — `on` and `off` values. On a custom property both are required; on a data attribute
    `off` may be left out, which removes the attribute.
- Exactly one target per tweak: `"var":"--name"` (a custom property on `:root`) or
  `"attribute":"data-name"` (a `data-*` attribute Mokun sets on `<html>`). `range` and `color`
  take a `var`; an attribute takes only `select` or `toggle`.
- `default` (optional) is the value to show while the page does not set the target itself, and its
  type follows the kind: `range` a number between `min` and `max`; `select` the `value` of one
  option (a string); `toggle` a boolean (`true` is the `on` state); `color` a color string (`#rgb`,
  `#rrggbb` or a `rgb()` / `hsl()` / `oklch()` style function). A default of another type is
  ignored.
- An entry that breaks a rule is silently left out — check the JSON.

## Choices worth offering

Pick the ones this design really has, not all of them. Beyond density, accent, corners and motion,
three kinds of choice change how a design feels and are easy to forget:

- **Background.** A `select` on `data-surface` whose options are different grounds for the same
  content: light, dark, tinted (a hue of the accent at low chroma), a soft gradient, a quiet
  pattern (grid, dots, grain). Each option sets the page's color roles together — background,
  surface, text, border — so text stays readable on every ground; never swap only the background
  color. A plain light/dark choice is a `toggle` on `data-theme`.
- **Type.** A `select` on `data-type` whose options are real pairings, not single fonts: a serif
  display with a sans body, a grotesk throughout, a mono accent. The CSS maps each option to
  `--font-display` and `--font-body`; use system stacks or fonts the page already loads, with a
  fallback, and check that headings do not overflow at the widest face. Add a `range` on a
  unitless `--type-scale` (about 0.9–1.2) multiplying every size through `calc()` when text size
  matters to the design (a deck, a document, a dense app).
- **Layout variant of the main block.** A `select` on `data-layout` for the one structural choice
  (hero split or centered, grid or list, sidebar left or top). The options must differ in
  structure, not only in color.

Labels name the choice in the user's own words ("Hintergrund", "Schrift", "Textgröße" for a German
user), and each option says what it looks like ("Getönt", "Serif + Grotesk"), not a code word.

## Make the page obey them

A tweak only works if the page's CSS reads its target:

- A custom property must be **defined on `:root`** (a role inside `@layer defaults`, where the page
  keeps its role defaults) with the starting value, and used through
  `var()` everywhere it matters (`padding: calc(var(--space) * var(--density))`). Do not copy the
  value into literals.
- A data attribute must be **present on `<html>` in the file** with the starting value
  (`<html lang="de" data-hero="split">`), and the CSS must react to every option:
  `[data-hero="centered"] .hero { text-align: center; }`,
  `[data-motion="off"] * { animation: none !important; transition: none !important; }`.
- Choose tweaks that change the design for real (layout variant, density, accent, corner style,
  motion, type scale) — not a duplicate of something the user can already do by editing the page.
- Keep the page good at every setting: check the extremes of each range and each option.

The user's choices are saved into the page, so you see them the next time you read it: keep
the declaration and the starting values intact when you edit the page, and extend the block when
you add a new decision.
