---
title: Math explainer
description: A canvas blackboard-style explainer: formulas and curves are written, then transform into the next concept.
fonts:
  - NotoSansSC-500.woff
  - cmunrm.woff
  - cmunti.woff
  - EBGaramond-400i.woff
---

# Math explainer

**Look.** Pure black, serif Computer Modern type, formulas written stroke-first then filled, colour = concept name; in the manner of a blackboard explainer series.

**Best for.** a mechanism that turns into the next step: formulas, curves, algorithms. One sentence is one animation.

**Structure of the example.** one 10 s film: a title, a formula and a loss curve, a second formula that transforms from the first, two points, a second curve that morphs from the first, a highlight on one point.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-math/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
- The whole film is the JSON in `<script type="application/json" id="clip-spec">`; the script below it only mounts
  it. Change the text, numbers and cue times in the spec, not the engine files in `vendor/clip/`. A cue kind the
  grammar does not know is ignored silently; a problem the author should fix (a missing font or image, a broken
  spec) is written on the frame in a red box.
- Common fields: `duration` (seconds, at least the last cue), `pace` (multiplies every cue time and `duration`; the
  example is denser than a calm film, so 1.5 to 2.5 slows it), `fps` (30), `safe` (`{ top, bottom, left, right }` in
  pixels the layout keeps free, for burned-in captions), `alpha` (no background, for compositing), `theme` (palette slot → colour, below). A cue's `at` is
  the second the thing first shows. Each cue plays a default sound by kind (`sfx` names another, `false` mutes it),
  and every beat is a scene label for the music (`scene:<id>`, numbered from 1).
- A vertical film: set `data-width="1080" data-height="1920"` on `#film` and the same size on the canvas; every
  grammar has a portrait layout. Keep `data-duration` and the spec's `duration` in step.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them. The film is drawn on the canvas by `vendor/clip`, whose palette comes from the page's roles (`--bg`, `--fg`, `--accent`, `--success`, `--warn`, `--danger` …): a linked design system repaints it with no spec field, so leave colours out of the spec unless the brief names a brand colour — `theme` (`{ "accent": "#…" }`, any palette slot) or the grammar's own colour fields below replace that one colour.

## Spec fields

- `title`: written first; a further title fades the old one up and out.
- `equation`: `data.tokens` is an array of tokens `{{ s, it?, col?, gap?, sub?, sup? }}` (`col`: a manim colour name — `BLUE_C` is the accent, `YELLOW` warn, `GREEN_C` success, `RED_C` danger, and
  `TEAL_C` `GOLD_C` `PURPLE_C` `MAROON_C` `BLUE_D` `BLUE_E` `GREY_A`…`GREY_E` follow the palette's hue and tones, so a
  design system recolours the formula and one name stays one colour — a slot name, or `#hex`); with only `text` the grammar splits it (single letters
  italic, runs of two or more letters upright). From the second equation on it transforms from the previous one:
  the same symbol moves, the rest fade. Use only symbols the bundled fonts have (the Computer Modern pair, EB
  Garamond for θ ∇ − ← and the like).
- `line`: the axes first, then a curve: `data.values` `[y, ...]` (evenly spaced) or `data.points` `[[x, y], ...]`,
  `text` the label, `data.color` (a name above, a slot such as `accent`, or `#hex`). From the second `line` on the previous curve morphs into this one.
- `point`: one key point per line; a new point greys the older ones.
- `highlight`: a yellow frame that stays: `data.index` counts the points from 0 (latest by default);
  `data.target: "equation"` frames the formula.

**Rules.** One sentence is one animation. Colour carries meaning, the same symbol keeps the same colour throughout. Equations are the hero; keep points to a short line each.
