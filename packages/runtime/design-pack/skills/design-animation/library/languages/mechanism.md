# Mechanism

Says: this is why it works; you can see it for yourself. · Best for: AI/ML, algorithms, science, finance mechanics, "how X works under the hood".

Mathematical and algorithmic ideas shown by continuous transformation of the same objects, in the register of 3Blue1Brown: an equation rearranges, a curve deforms, vectors rotate, tokens flow through attention, epicycles trace a drawing. Avoid it for launches with nothing to explain, for stories and for fast hype.

## Look

- Dark ground (or the brand's), bright strokes; maths set cleanly (real glyphs, proper fractions and indices, not text approximations).
- Colour carries identity: the same quantity keeps its colour through every step.
- One new idea per sentence of caption; the picture changes when the sentence does. A final frame shows the whole mechanism at once.

## Motion

- Slow and deliberate: `inOutCubic`, 0.8-1.5 s per transformation, holds while the idea sinks in (`references/motion-rhythm.md`).
- Objects transform instead of being replaced: a term slides to its new place, a curve morphs point by point, a shape grows from the one before.
- The camera moves only to follow the object in focus.

## Build

- SVG for formulas and diagrams, canvas for many-point curves. Morph a path by interpolating matched point lists (same count in both states) inside one beat's `onUpdate` (animate a plain object `{ k: [0, 1] }` and write the interpolated points from `k`); moving terms are separate elements animated in `x`/`y`.
- Parametric motion (a rotating vector, epicycles, a sampled curve) is a pure function of `t`; drive it from a plain-object proxy beat or draw straight from the timeline time (`tl.currentTime`, milliseconds).
- Captions are timed on the same timeline as the visuals; each transformation starts with its sentence.

## Pitfalls

- Labels popping in without motion meaning.
- Ten things moving at once.
- A transformation faster than the explanation.
- Pairs well with: `library/languages/system-diagram.md` for the surrounding architecture, `library/languages/data-story.md` for the evidence.
