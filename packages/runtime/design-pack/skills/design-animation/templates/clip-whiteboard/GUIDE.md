---
title: Whiteboard explainer
description: A canvas hand-drawn whiteboard: a marker writes points, draws icons and arrows and circles the one that matters.
fonts:
  - LXGWWenKai-500.woff
---

# Whiteboard explainer

**Look.** Off-white board, black hand-lettered ink, one orange accent; a marker pen that is always at the newest stroke, a camera that follows downward and pulls back at the end.

**Best for.** step-by-step reasoning, chains of cause, "why" explainers.

**Structure of the example.** one 10 s film: a title, three points each with a drawn icon, and an orange circle around the last point.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-whiteboard/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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
- Images sit in `assets/` beside the page and are fitted (contain), never cropped. Point `image` at your own files; a real screenshot keeps its real source, made-up data keeps a visible "sample data" label.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them. The film is drawn on the canvas by `vendor/clip`, whose palette comes from the page's roles (`--bg`, `--fg`, `--accent`, `--success`, `--warn`, `--danger` …): a linked design system repaints it with no spec field, so leave colours out of the spec unless the brief names a brand colour — `theme` (`{ "accent": "#…" }`, any palette slot) or the grammar's own colour fields below replace that one colour.

## Spec fields

- `data.accent`: the orange (a colour; by default the palette's accent).
- `title`: the title (from 7.5 characters per second; it speeds up when it would not finish before the next cue).
- `point`: a key point: a small circle is drawn as the bullet, then the text (from 16 characters per second).
- `draw`: a hand-drawn icon, `data.icon` one of `person cat network doc chat bulb check cross screen stack gear
target clock chart`; `text` the caption; it sits beside the line just written; consecutive icons are joined by
  orange arrows (`data.arrow: false` for none).
- `image`: a screenshot or sketch revealed by a zig-zag stroke, then framed; fitted, never cropped.
- `highlight`: an orange circle: `data.index` counts the points (from 0), `data.target` (`title`, `draw`, `image`)
  circles that kind instead, `data.style: "underline"` underlines. Without `index` it takes the latest item.
- Layout adapts: landscape puts icons and images right of the text, five or more points make two columns, the type
  size follows how much there is, and the camera moves down only when it does not fit.

**Rules.** Short lines (a few words each), one icon per point, three to five points. The pen writes only what is in the spec.
