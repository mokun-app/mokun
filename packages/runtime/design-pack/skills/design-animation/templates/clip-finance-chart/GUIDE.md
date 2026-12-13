---
title: Finance chart story
description: A canvas newsroom-style chart film: layout, axes, data growing, one callout. Bars, a line or candles.
fonts:
  - NotoSansSC-500.woff
  - NotoSansSC-700.woff
  - RobotoCondensed-var.woff
---

# Finance chart story

**Look.** White page, a red rule and flag at the top, a bold sans title, a grey unit subtitle, a source line and a badge; the data in blue (bars) or red / green (line, candles); condensed figures.

**Best for.** revenue, growth, share, a trend with one turning point: numbers people will check.

**Structure of the example.** one 7 s film: the layout, five bars growing, one callout on the last bar.

## Use it

- Copy the engine and the two page scripts into the artifact folder first (byte copies):
  `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`,
  `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`,
  `read_skill_file path=clip to=artifacts/<name>/vendor/clip`. Then start the page as a copy of
  `templates/clip-finance-chart/example.html` as `SKILL.md` says. The fonts it draws with sit in `assets/fonts/` beside it.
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

- `data`: `title`, `unit` (the subtitle: measure and unit), `source` (lower left), `badge` (drawn only when given),
  `chart` (`bar`, `line` or `candle`), `series` (`[{{ label, value, color? }}]`, or candles `[{{ label, o, h, l, c }}]`),
  `decimals`, `prefix`, `suffix`, `highlight` `{{ index, text, sub }}`, `colors` `{{ main, accent, dim }}` (by default the bars follow the accent, the flag, callout and line follow the danger role, up / down candles danger / success, dim a tint),
  `upDown` (`cn` red up / green down, or `us`).
- Cues: `title` (the layout), the data cue (`bar`, `line` or `candle`, matching `data.chart`) grows the data from
  `at` (several `bar` cues with `data.index` let each bar land on its own beat), `highlight` pops the callout dot
  (`text` / `sub` override `data.highlight`), `number` is a big number (`data` `{{ value, prefix, suffix, decimals }}`,
  `at` is when it settles).
- When a line or candle axis does not start at 0 the subtitle says so by itself.

**Rules.** Bars start at 0. The animation changes how a value appears, never the value. Units go in the subtitle. Made-up data keeps its badge and a source line that says so; real data gets a real source and no badge. One callout per shot.
