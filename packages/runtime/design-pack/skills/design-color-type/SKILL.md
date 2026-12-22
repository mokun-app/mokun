---
name: design-color-type
description: Design project skill for color and type pairings — a specimen board that shows a palette with hex values and contrast ratios next to a type pairing and its scale.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Color + type pairing

The output is **a specimen board as one HTML page**: a color
palette and a type pairing for a brand, product or mood, shown so the user can judge them and
reuse the values. It is lighter than a full design system — no components, no voice guide. The preview shows the board live beside the chat.

## Files in this skill (read with `read_skill_file`)

- `references/craft/color.md` — building palettes, roles, contrast. Read it before the first draft.
- `references/craft/typography.md`, `references/craft/typography-hierarchy.md` — pairing and scales.
- `references/craft/accessibility-baseline.md` — contrast thresholds.
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/color-science.md` — OKLCH ramps, hue relationships, computed contrast (WCAG 2 and APCA) and palettes for data.
- `references/theme-presets.md` — ten small ready-made palettes for a quick start without a design system.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

## Before you build

When the brief leaves open the subject (brand, product, mood words), light or dark use, or a
color or font the user already has, ask those decisions once with `request_user_input` — a
`questions` list of up to three `choice` steps with 2–4 options each — before writing anything.
A brief that already answers them goes straight to building; never ask in prose and never ask
twice. An existing design-system notice in the conversation is a starting point to refine, not
to ignore.

## Build

1. Palette: 5–8 colors with roles, not just a row of chips — background, surface, text, muted
   text, primary accent, secondary accent, and status colors when useful. Derive shades in
   `oklch()` from a few base hues so the set holds together.
2. Type pairing: a display family and a text family (or one family in two roles), loaded from the
   usual font CDN, each with a fallback stack. Name why they pair (contrast of structure, shared
   proportions, era).
3. Write `artifacts/<short-name>/<short-name>.html` with `workspace_create` (or one
   `artifact action=create` call): every value as a custom property on `:root` first, the board built
   only from those properties.
4. The board shows:
   - each swatch large, with its role, hex value (`#RRGGBB`), and the `oklch()` value;
   - a contrast table: text and accent colors against the background and surface colors, with
     the computed WCAG ratio (to one decimal) and a pass mark for 4.5:1 (body) and 3:1 (large
     text) — compute the ratios with the relative-luminance formula, do not estimate them;
   - the type scale (for example 12 / 14 / 16 / 20 / 25 / 31 / 39 / 49 px on a 1.25 ratio) set
     in the real fonts, with size, line height and weight per step;
   - a short specimen: a headline, a paragraph and a caption in context, on the light and (when
     agreed) the dark background, using the palette as it would be used.
5. Keep values copyable: hex and font stacks as selectable text, not images.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — for example "Warm editorial" and "Cool technical". Directions
differ on a named axis: temperature, contrast, serif or sans, saturation. Never start a new
folder for a variant.

## Edit

A comment or a picked element names one swatch or type step: change the custom property behind it with
`workspace_replace`, then recompute the contrast rows it affects.

## Check before you finish

Every text pairing the board recommends passes its contrast threshold; a failing pair is marked
as such, not hidden. Run `references/critique.md` (craft and originality first). Reply briefly:
the palette roles, the pairing and why it works, which pairs fail contrast, and 2–3 concrete
next steps (the design-system medium can grow this into components).
