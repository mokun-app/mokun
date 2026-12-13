---
title: Kinetic type explainer
description: A canvas explainer where words are the actors: key words slam in, colour bands wipe between pages, a progress track counts a list.
fonts:
  - NotoSansSC-900.woff
  - NotoSansSC-800.woff
  - NotoSansSC-700.woff
---

# Kinetic type explainer

**Look.** Four flat page colours (yellow, orange-red, navy, cream) with a faint dot grid, one heavy sans, the key word enormous and the subline one tenth of it; 1920×1080 on a canvas.

**Best for.** lists and stages (three reasons, three steps), chapter cards, a one-line takeaway, a single number.

**Structure of the example.** one 8 s film: title page, three `point` pages with a progress track and a giant background number, a highlighter on the last key word.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-kinetic-type/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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

- `title` | `point`: one page. `text` is the key word (too long shrinks, at most two lines), `sub` the subline,
  `data.label` a small label at the upper left, `data.key` one word of the subline set in the accent colour,
  `data.num` the giant background number of a list page.
- `number`: a page with a big number: `data` `{{ value, prefix, suffix, decimals }}`, `at` is when it settles (the page
  appears 0.7 s earlier and rolls); `text` or `sub` is its description.
- `highlight`: on the current page brushes `data.word` (a word of the key word) with a highlighter and a small zoom;
  without `word` the whole key word.
- Two or more `point` pages make a list: a progress track and the giant number appear by themselves.
- `data.palette`: `[[background, text], ...]`, one pair per page in turn: a slot name or any colour each. By default the pages are `accent`/`accentOn`, `warn`/`onWarn`, `deep`/`accent` and `bg`/`fg`, and a text that would not read on its page is swapped for the page's fg or bg.

**Rules.** Few pages and few words: 2 to 5 cues in 3 to 8 s, a key word of one or two words, one number per page. No more than about five list items.
