# Avoiding the generic look

Generated design drifts to the same defaults. Avoid them on purpose. The longer catalogue with
reasons is `craft/anti-ai-slop.md`.

## Visual

- No full-screen purple-to-pink or rainbow gradients; a gradient is at most a subtle accent.
- No "rounded card with a colored left border" as the default emphasis — use contrast, size or a
  plain rule instead.
- No emoji as icons or bullet decoration.
- Do not draw people, devices, products, logos, scenes or illustrations by hand in SVG or CSS. A
  neutral block labelled with its purpose and size (`Product photo · 1200×800`) is better than a
  clumsy drawing; real assets come from the user or the brand (`brand-and-facts.md`). Drawn
  shapes are for simple geometry and charts. The exception is a 3D object skill's scene, whose
  subject is modelled from geometry in code.
- Not every heading needs an icon; not every section needs a card. Content chopped into identical
  rounded cards — one radius on everything whatever its rank, the same soft grey shadow under each —
  is the SaaS kit; let hierarchy decide radius, elevation and grouping.
- Ambient motion nobody asked for (every section fading up, every card with a hover transition)
  reads as generated. On a page, spend motion once — one load sequence or one reveal — and
  otherwise only where it answers a person's action (opening, expanding, confirming). Animation
  pieces follow their skill's motion rules instead.
- Pure `#000` on pure `#fff` is harsh; a slightly tinted neutral reads as material.

## Template chrome

Marks that appear on generated pages whatever the subject. Use one only when the content calls for
it, because structure should carry information rather than decorate:

- A tracked-out ALL-CAPS eyebrow above every heading, or any label that only restates what follows.
- One word of a headline picked out in italic, bold or another color.
- Numbered markers (01 / 02 / 03) on content that is not a sequence. Numbers say "in this order";
  use them for steps and timelines. The same test applies to outlines, borders and dividers.
- Meta strings joined with middle dots, labels built as "WORD — fragment", an arrow appended to
  every link and button.
- A monospace face for small labels on a page that has nothing to do with code or data.

Whole looks are defaults too: warm cream paper with a high-contrast serif and a terracotta accent;
near-black with one acid-green or vermilion accent; a broadsheet of hairline rules, square corners
and dense columns. They suit some briefs. Where the brief or the design system fixes a look, follow
it exactly, even when it is one of these. Where an axis is free, do not spend the freedom on a
default.

## Content

- No invented numbers ("10,000+ customers", "99.9 % uptime"), testimonials, logos or quotes. Use
  the user's material or a labelled placeholder.
- No filler sections to make a page look full. If removing an element does not make the design
  worse, remove it.
- Write real copy for the brief, in the user's language, never lorem ipsum.

## Words in the design

Words are design content, not decoration: they exist so the person can understand and use the page.
Ask what the design must say and say it once. Examples are English; the rules hold in any language.

- Write from the user's side. Name things by what they do for the person (they manage
  notifications, not webhook config); describe what something is or does instead of selling it.
  Specific and legible beats clever.
- Active voice. A button says what happens: "Save changes", not "Submit". An action keeps one name
  through the whole flow — the button "Publish" leads to a confirmation "Published".
- Failure and emptiness give direction, not mood. An error says what went wrong and how to fix
  it, in the interface's voice rather than a person's: no apology, nothing vague. An empty screen
  invites the next action (`craft/state-coverage.md` has the layout of both).
- Plain verbs, no filler, a tone that fits the brand and the audience; each written element does
  one job.

## Type and color

- Pick a deliberate pairing (serif display + sans body, or mono display + sans body) from the
  design system; never more than two families.
- Take colors from the design system. Missing shades: derive them from a system color (same hue,
  different lightness) instead of inventing a palette.
- Dark mode is not an inversion; skip it unless the design system defines it.

## Layout

- The "hero + three feature columns + testimonials + call to action" landing page, the
  everything-is-a-bento grid and the hero of a big number with a small label, supporting stats and a
  gradient accent are clichés; use them only when the content really has that shape. Open with the
  most characteristic thing in the subject's world instead (`workflow.md`, ground the design).
- Vary rhythm: asymmetric columns, a full-bleed band, a narrow text column — chosen for the content.
- Make one deliberate, slightly unexpected decision the brief invites (scale, a single bold color,
  a type treatment) rather than many safe ones. Spend boldness in that one place and keep what
  surrounds it quiet; before delivery, remove one element that does not serve the brief.
