# Flat world

Says: wonder; here is what is inside; how big or small this is. · Best for: science, health, education, "what is inside X", calm explainers with warmth.

A flat, saturated illustrated world, in the register of Kurzgesagt: soft gradients, rim light, thick rounded forms, small figures for scale, and a camera that travels across scales (inside a cell, across a city, out to the planet). Avoid it when a real product must be seen as it is, or for real people and events.

## Look

- Flat shapes with one soft gradient each and a rim light on one edge; a limited saturated palette (4-6 hues plus a dark ground); generous rounding; no outlines, or one consistent weight.
- Small figures act as scale references and carry emotion; give each a purpose in the story.
- Constant gentle secondary motion (floating, breathing, a slow rotation) under clear primary actions.

## Motion

- Slow parallax pans (layers at different speeds), deep push-throughs from one level to the next; `inOutSine` drifts for ambient loops, a soft overshoot spring for figures' actions (`library/techniques.md`).
- Scale travel: push through one object until it fills the frame, and let its inside be the next level. Hold each level long enough to read (`references/motion-rhythm.md`).

## Build

- SVG (or canvas) scenes as layers inside one `#world` element with depth values; the camera is that element's translate and scale, and each layer shifts by `camera * (1 - depth)` for parallax.
- Build levels as separate groups with the same centre point, so a push-through is a scale beat on the outer group while the next level scales up from small.
- Gradients are `linearGradient` or `radialGradient` defs shared across shapes; rim light is a thin offset duplicate path or a clipped inner stroke.
- Ambient motion: finite looping beats (`loop: n, alternate: true`, n from the piece length; never `loop: true`) with slightly different durations per element, placed on the timeline so a seek still gives the same frame.

## Pitfalls

- A generic stock-illustration look; too many outlines.
- Figures without purpose; a world so dense nothing leads the eye.
- Palette drifting between scenes.
- Pairs well with: `library/languages/character.md`, `library/languages/mechanism.md`, `library/languages/data-story.md`.
