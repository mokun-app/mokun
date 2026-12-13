---
title: Flat-world explainer
description: A canvas flat-illustration explainer: a glowing planet is the concept, satellites are its parts, and the camera dives in to see what is inside.
fonts:
  - NotoSansSC-800.woff
  - NotoSansSC-500.woff
---

# Flat-world explainer

**Look.** A deep indigo night sky, two-tone flat planets without outlines, label capsules, signals along the links, always something moving gently; in the manner of flat science explainers.

**Best for.** "what is inside X": systems, parts, scale, calm science narration.

**Structure of the example.** one 10 s film: a title, three satellites around the centre planet, a dive into one satellite, two satellites of the new layer, a push-in on one.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-flat-world/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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

- `data`: `center` (the first layer's planet name), `flow: true` chains the nodes in order with numbers (for "first,
  then"), `planetColor` recolours the centre planet (a colour or a slot name; by default the palette's `planet`).
- `title`: letters rise at the top; it fades at the first `highlight` or `enter`.
- `point`: a satellite of the current layer: `text` its label, `data.color` its colour (a slot name such as `warn`, or `#hex`; by default the palette's accent, warn, magenta, success, danger, violet in turn). Up to 3 sit on the
  upper half circle, 4 or more go round a full circle.
- `highlight`: the camera pushes in on node `data.index` of the current layer (from 0, latest by default); the
  others dim (1.2 s).
- `enter`: dives into node `data.index` (latest by default): push in, a full screen of its colour, pull out of a new
  planet named `text` (the node's own name by default). Later points belong to the new layer; write their `at`
  after `enter.at` plus 1.6 s (`dur`).

**Rules.** Three to five satellites per layer, labels of one to three words. Calm motion: no more than one dive in 10 s.
