---
title: Interface in space
description: A product interface rebuilt as layers in CSS 3D — a camera swing, a drift, a push into a comment and a landing on the flat screen.
fonts:
  - Inter-var.woff
---

# Interface in space

**Look.** Warm paper ground (`#F3F0E8`), ink (`#1B2A2F`), one vermilion accent (`#E4572E`) and a teal for "done". A product window (an invented release board, "Kestrel") is cut into three layers — the board, an inspector, a timeline — that stand off the window in depth, then collapse into the flat screen. Inter at weight 650 to 760, on a 1920×1080 stage.

**Best for.** software and app launches, "how it is built" tours, a first second that already moves, UI films that need sharp text at any distance.

**Structure of the example.** one film (11 s, 1.4 s of it a hold on the last frame): swing reveal from a close oblique shot → orbit drift while the cursor travels → click, pin, comment card → push into the comment, the reply lands and the due date changes → layers collapse and the camera lands flat → pan out to the title.

## Use it

- Start from `templates/interface-in-space/example.html`: keep its structure and camera; replace the product, every word, number and colour with the brief's. Rebuild the product's own screens in HTML at the same sizes (a capture cut into layers with `background-position` works too) — never leave the invented board in place, never draw grey boxes.
- Copy `references/vendor/anime.umd.min.js` and `references/vendor/motion-kit.js` to `artifacts/<name>/vendor/` (byte copies); the page loads both. The film is one paused Anime.js timeline registered with `MokunMotion.register(tl)`; the camera is `MokunMotion.space(world, { perspective, width, height })` (`references/motion-depth.md`, `references/animejs.md`).
- Layers are absolutely placed children of `#app` and lift apart with `z` tweens (60 to 700 px); `Z` holds the resting heights. A piece that must change on screen (the comment, a value that updates) is real markup over its layer in `#overlay`, which is not clipped, so it can stand in front of the layer in z.
- Camera: `cam.set(pose)` is frame zero, each `cam.to(tl, seconds, pose)` a full pose planned in time order. Aim at a point `[x, y, z]` in world pixels (the sum of the left/top offsets of the chain plus the lift) or `fit` an element; end with `flat: true` to land exactly on the flat layout.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Planes that meet in the flat state are a few px apart through the CSS `translate` property (slots, overlay, pin), and the layers collapse to `Z.flat`, so depth order is never a tie. Keep that when adding layers.
- A property tweened twice on one element gives the later tween only its end value; a layer whose first tween starts after 0 gets its first frame from a `tl.set` at 0. Entrances that start hidden are hidden in CSS.

**Rules.** Every stretch has a camera move; frame 0 is already full of product; the last move settles on the hero frame; no spin without a target, no move that ends on empty space — look at frame 0 and the middle of the swing.
