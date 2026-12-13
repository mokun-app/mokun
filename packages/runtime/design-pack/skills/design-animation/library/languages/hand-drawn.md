# Hand drawn

Says: human, approachable, honest, thinking out loud. · Best for: education, step-by-step reasoning, friendly brands, annotation over real UI, small warm announcements.

Lines that draw themselves, boiling outlines, doodles and annotations: the whiteboard explainer, doodle icons that bounce and gather into a logo, a coil that grows into a skyline. In an AI context the hand is a differentiator. Avoid it when precision and premium polish are the brand.

## Look

- Paper or riso grain; one or two ink colours; slightly uneven line weight.
- Writing appears as it is said, or just after the phrase starts. The piece ends on the whole board, or loops by reversing back to the start.
- Use a genuine drawn style: handwriting fonts pretending to be hands read as fake.

## Motion

- Stroke draw-on follows the pen's speed: faster along straights, slower into corners, never a uniform rate (use an ease like `inOutCubic` per stroke, with the stroke's duration scaled by its length).
- Boiling lines: the path jitters slightly every 2-3 frames from a seeded value, so a still drawing stays alive. Boil only the lines that should feel drawn, not everything.
- Pops (a doodle landing) use a squash-and-stretch spring (`library/techniques.md`). Locked frame, or slow pans across a big board.

## Build

- SVG paths drawn with `anime.svg.createDrawable` (`draw: "0 1"`); `stroke-linecap: round`.
- Boil: an SVG filter with `feTurbulence` + `feDisplacementMap` (low scale, 1-3), whose `seed` attribute is stepped by `Math.floor(t * 12)` inside a beat's `onUpdate`; so the same frame always gets the same wobble.
- Hand-placed wobble in the geometry itself: offset path control points by seeded noise when building the paths.
- Arrows, underlines and circles are paths drawn slightly past their start, as a hand overshoots.

## Pitfalls

- Perfectly uniform stroke speed.
- Boil on everything, which reads as noise.
- Wiggle that is random rather than seeded, so previews and exports differ.
- Pairs well with: `library/languages/editorial-collage.md` for annotating evidence, `library/languages/character.md`, `library/techniques.md` for draw-on helpers.
