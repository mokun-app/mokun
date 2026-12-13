# Canvas film engine

A rewrite of the clip runtime of two MIT-licensed projects:

- huashu-motion (GitHub `alchaincyf/huashu-motion`, `runtime/clip/`, commit
  52467f99c602b76ba86d511d37acdfe93fa1e16e), Copyright (c) 2026 Huashu
- huashu-art-motion (GitHub `alchaincyf/huashu-art-motion`, `scripts/engine/`, which
  huashu-motion's runtime was adapted from), Copyright (c) 2026 alchaincyf

What is here, and how it differs from the upstream code:

- `lib/palette.js` — not from upstream: the one place the engine gets its colours (each grammar's designed look, re-anchored on
  the page's `--bg --fg --accent` and status roles, so a design system recolours a film). The other files hold no colour literal.
- `lib/*.js` — the drawing libraries (`util paint kit motion camera diagram typo chart ui collage`), with
  comments translated to English and the helpers no grammar calls removed. `lib/shapes.js` keeps only the
  generic flat-illustration helpers (two-tone facets, glow, vertical gradient, circle path) of upstream's
  `lib/toon.js`.
- `grammars/*.js` — seven of the eight grammars (`t1_3b1b`, `t2_keynote_ui`, `t3_finance_chart`,
  `y1_kurzgesagt`, `y2_vox`, `y3_whiteboard`, `y5_kinetic_type`), drawing the same pictures as upstream
  (checked frame by frame), with the pickable-region bookkeeping removed.
- `clip.js` — ported from GSAP to Anime.js 4 and the page's motion kit (`MokunMotion`): the film is driven by
  one paused timeline, scene labels and cue sounds are declared on it, and fonts and images are awaited
  through `MokunMotion.ready`. Studio-only parts (composition variables, narration word anchors, region
  picking) are gone; the spec JSON is what a film's author edits.

Not included, because it is not licensed for reuse: the "bean Huashu" cartoon character and the storytime
grammar built on it.

The fonts the grammars draw with are not part of the engine: each template stages the ones it uses from the
design pack's font set (SIL Open Font License 1.1).

## MIT License

Copyright (c) 2026 Huashu, Copyright (c) 2026 alchaincyf

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
IN THE SOFTWARE.
