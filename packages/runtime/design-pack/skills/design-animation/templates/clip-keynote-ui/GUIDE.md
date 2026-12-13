---
title: Keynote UI explainer
description: A canvas product explainer: blurred title, frosted-glass feature cards, a screenshot card with a framed detail and a big number.
fonts:
  - Inter-var.woff
  - NotoSansSC-500.woff
  - NotoSansSC-700.woff
---

# Keynote UI explainer

**Look.** A dark gradient-blob background with grain, Inter type, glass cards that rise and turn to face front with a light rebound, one accent colour (the palette's accent, `#3d6bff` by default).

**Best for.** product and feature launches, specs, a tutorial screenshot, a single headline number.

**Structure of the example.** one 10 s film: title, three feature cards on one screen, a big number, a screenshot card with a framed detail.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-keynote-ui/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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

- `data`: `eyebrow` (small text above the title), `title`, `subtitle`, `accent` (a colour; by default the palette's accent).
- `title`: the title floats in out of blur on `at`; `text` / `sub` override `data`.
- `card` | `step` | `image`: one card: `text` the title, `sub` the description, `image` a screenshot path.
  Without an image it is a feature card: up to 3 consecutive ones share a screen; `data.icon` is one of `wave
memory agent clock phone layers chart code check play bolt lock` (without it the step number is drawn),
  optionally a big number (`data.value`, `prefix`, `suffix`, `decimals`, `label`) that counts once the card has
  settled. With an image it gets a screen of its own, the screenshot contained; a tall image in landscape becomes
  "text left, image right". Step numbers follow the order of appearance (`data.step` sets one).
- `highlight`: frames a part of the current screenshot card: `data.rect` `[x, y, w, h]` as 0..1 fractions of the
  image; `text` an optional label.
- `number`: one big number alone on a screen: `data` `{{ value, prefix, suffix, decimals, label }}`, `at` is when it
  settles (it counts from 0.9 s earlier and the previous screen leaves then).

**Rules.** One thing per screen. Never crop a screenshot. Keep the highlight rect to one detail; the guess of a rect is often 20 to 30 % off, so look at the frame.
