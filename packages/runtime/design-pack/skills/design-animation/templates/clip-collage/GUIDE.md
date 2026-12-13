---
title: Editorial collage
description: A canvas desk collage: clippings and screenshots laid on paper, joined by a red string, with highlighter and a chasing camera.
fonts:
  - NotoSansSC-800.woff
  - NotoSansSC-700.woff
---

# Editorial collage

**Look.** A paper desk in the manner of editorial video collages: torn labels, tape, a red string, a smooth camera at 60 fps while things on the desk step on twos (12 fps), a vignette and fixed paper grain.

**Best for.** arguments built on real screenshots, documents and clippings: "look at this line".

**Structure of the example.** one 9 s film: a title strip, a landscape image, a highlight on one detail, an index card, a portrait image.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-collage/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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

- `data.accent`: the red of the string and the circles (a colour; by default the palette's accent).
- `image` | `clip`: a screenshot, photo or clipping: `image` the path, `text` an optional black label below,
  `data.halftone: true` converts it to greyscale halftone (the original colours are kept by default); it slides in
  on `at`. A landscape image is laid left to right, a portrait one top to bottom.
- `title`: a black strip with white text, typed at 13 characters per second. `point`: a ruled index card, typed.
- `highlight`: on the current image `data.rect` `[x, y, w, h]` (0..1 of the image): the highlighter sweeps, a red pen
  circles it, the camera pushes in on that part.

**Rules.** No pure concepts without real material: an invented clipping reads as fake evidence. Label made-up data. Two to four items in 9 s.
