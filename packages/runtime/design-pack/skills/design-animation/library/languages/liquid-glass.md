# Liquid glass

Says: premium, modern, delightful consumer product. · Best for: consumer apps on Apple platforms, photo and media apps, lifestyle products.

Refractive glass toolbars, orbs and lock screens over photos; droplets that stretch into controls; goo merges. The iOS-26-flavoured consumer language. Avoid it for developer tools and anything that needs flat clarity.

## Look

- Glass refracts what is behind it: chromatic edges, a bright rim light, a faint inner shadow. Real photography behind the glass; over flat colour there is nothing to refract.
- Few glass elements per frame; the content, not the glass, is the subject.

## Motion

- Liquid morphs: a word melts into a droplet that stretches into a toolbar; an island pinches off a bubble. Springs with slight overshoot so everything feels touchable (`library/techniques.md`).
- Merge and split with goo, then settle into crisp shapes on the hold.

## Build

- Glass element: a clipped copy of the background (same image, same transform, offset so it aligns) behind a rounded-rect with `backdrop-filter: blur()` and saturation, plus an SVG `feDisplacementMap` for refraction. A displacement map from a rounded-rect distance field, rendered at three slightly different scales for the R, G and B channels, gives chromatic edges.
- Goo: apply `blur` then an alpha threshold (`feColorMatrix` with a steep alpha row) to a group of circles; composite the sharp source on top.
- Where `backdrop-filter` or SVG filters do not render in the exporter, bake the glass into canvas: draw the background, then the displaced, blurred crop inside the element's path.
- Heavy filters render slowly: keep the glass count small, animate transforms rather than filter parameters, and check frames in the preview.

## Pitfalls

- Glass over flat colour; plain blur used as fake glass.
- Too many glass layers, which turns the screen to mud.
- Filters so heavy that the piece stutters in the export.
- Pairs well with: `library/languages/continuous-morph.md`, `library/languages/photo-led.md`.
