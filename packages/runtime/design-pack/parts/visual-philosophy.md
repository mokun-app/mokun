# Visual philosophy

For a page that exists to be looked at — a poster, a cover, a social image, an art object, a
visual idea — when the brief gives a subject or a mood more than content. A page that mostly
carries information follows `workflow.md` and `design-directions.md` instead. The method: write a
short visual philosophy first, then express it as one composition that is mostly image and
carries little text. The user's own words come first: a named style, colors, a format or text in
the brief are the foundation, never overridden.

## 1. Write the philosophy

Say it in your reply before the first file is written, with the other assumptions.

- **Name the movement** in one or two words, your own — never a living artist's or studio's name.
- **Four to six short paragraphs**, each aspect once: space and form; color and material; scale
  and rhythm; composition and balance; hierarchy. Concrete decisions, not mood adjectives — what is
  large, what stays empty, how many colors, what repeats and at what pitch. Specific about the
  direction, open about the details, so the build still has room to decide.
- Keep it a visual language that could serve another subject; the subject enters in step 2.

A philosophy in brief: "Tide Table" — weight sits in the lower third of a tall, quiet field; one
band of fine marks at a fixed pitch reads as a horizon, each mark one step different from its
neighbour, so time is read without a word. Bone paper, one deep sea-green, one ink, nothing else.
Asymmetric: the largest empty area is the point. One word at display size, everything else at
caption size.

## 2. Find the quiet reference

Take the brief's subject and find one thread that really belongs to it — a proportion, a rhythm,
a material, a structure it has — and weave it into the form, the color or the repetition. Someone
who knows the subject recognises it; everyone else sees a composed picture. It is not an
illustration: `anti-generic.md` still rules out hand-drawn people, products and logos. Geometry and
type carry the reference.

## 3. Express it on the page

- Decide the format first (a fixed canvas, centred and scaled to the window, as the skill says).
  One composition, about nine parts image to one part text.
- Text is what the brief asks for (title, date, place, the line the user wanted), set as part of
  the composition: its scale, weight and position are the typographic decision. It stays legible
  (`craft/accessibility-baseline.md`) and fits: nothing clipped at the canvas edge, nothing
  overlapping by accident, real margins. Never lengthen the text to fill space and never add
  explanatory paragraphs — the information lives in the image.
- Draw from code: inline SVG for marks and shapes, CSS for fields and gradients, a short inline
  script that places repeated elements from one loop and one spacing unit. Repetition, grids and
  patterns suit the method; hand-placing two hundred elements does not. Randomness comes from a
  seeded generator (for example mulberry32), so every load gives the same picture.
- A generative system (flow lines, packing, subdivision) is stated as a few rules and three to six
  parameters — counts, scales, probabilities, thresholds — kept in one object at the top of the
  script, drawn to Canvas 2D or SVG. The philosophy chooses the rules; do not pick a pattern from a
  menu and decorate it.
- Colors: with a design system, the philosophy decides how it is used (proportion, which role
  dominates), not which colors (`page-tokens.md`); without one, three to five colors, as
  `theme-presets.md` offers for a quick start. One or two type families.

## 4. Refine, do not add

Look at the render with `workspace_browser_verify` in `inspect` mode and improve what is there:
snap edges to one unit, equalise gaps, drop a color or an element. When the urge is to add another
shape or effect, ask how to make what already exists more of one piece. Remove one thing before you
deliver.

## Series and variants

A series (a carousel, a set of covers) is one philosophy with a distinct variation per piece, so
the pieces read in order like prints from one plate. Variants for the user to choose between each
get their own philosophy, and the page `<title>` is the movement's name.
