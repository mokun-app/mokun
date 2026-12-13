# Photo led

Says: the real world; the lifestyle this product lives in. · Best for: travel, food, fashion, photo apps, UGC-style ads, anything whose value is visual.

Real photography or footage is the substance; motion design frames it: irises open onto photos, images scale small -> big -> several at once, graphics are painted on top, photos sit inside type and shapes, footage plays inside a phone or on a wall. Avoid it when there are no rights-cleared images; do not fake real places or people for a real brand with generated images without saying so.

## Look

- Strong, consistent photography graded alike (same contrast, tint and warmth); crop to the subject.
- Graphics painted over images (strokes, labels, circles) in one accent colour.
- Text over busy areas gets a scrim or sits on a quiet part of the frame.

## Motion

- Image transitions are shapes: iris, a mask growing from a line, a rect morph, a tile reflow (`inOutQuart`).
- Ads cut fast, 0.5-1.5 s per image, with a long hold on the hero image (`references/motion-rhythm.md`).
- Vary the move per image; a slow scale on every photo is the cliché to avoid.

## Build

- Images as `<img>` (or CSS backgrounds) in shape containers with `object-fit: cover`; masks with `clip-path` (`circle()`, `inset()`, `polygon()`) animated on the timeline, or a CSS `mask-image`.
- Tile reflow: a grid of cells, each showing a slice of the photo via `background-position`, staggered by distance from an origin.
- Photos in type: `background-clip: text` on large lettering, or an SVG `clipPath` with text.
- Footage plays from a local `<video>` file in the artifact folder; it plays muted from load or starts with `play()` at its cue, and the export steps it frame by frame (see `library/languages/talking-head.md`). Images and video are local files; nothing from the network at play time (`references/video-export.md`).

## Pitfalls

- Mismatched grading across photos.
- Ken Burns on everything.
- Text over busy areas without a scrim.
- Pairs well with: editorial-collage, liquid-glass, kinetic-type.
