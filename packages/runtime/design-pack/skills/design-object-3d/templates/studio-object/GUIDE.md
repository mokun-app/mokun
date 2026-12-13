---
title: Studio object
description: A product as objects in a lit studio — a device with its screen, an extruded logo and floating cards, filmed by one camera that swings, pushes in and lands.
fonts:
  - Inter-var.woff
---

# Studio object

**Look.** A warm paper studio (`#EFECE6`) on a curved sweep with no horizon, key / fill / rim light, soft shadows and a room reflection on the clearcoated device; one vermilion accent (`#E4572E`) in the logo and the type; Inter. The screen is unlit, so the interface keeps its real colours. An invented product (Halo, a lamp with an app) stands in for the real one.

**Best for.** product and logo hero films, hardware or app launches, a premium reveal where light and material matter more than UI text.

**Structure of the example.** one film (11.6 s, 1.4 s of it a hold on the last frame): a low, close swing onto the screen → drift → push into the screen while a click changes the scene → crane up and round to show the whole studio, the logo standing up on the floor → land on the hero frame (object right, type left) as the type comes in.

## Use it

- Start from `templates/studio-object/example.html`: keep its structure, camera and lighting; replace the product, the screen, the logo SVG, every word and the colours with the brief's. The logo is the real SVG, extruded path by path in its own colours — never retyped or redrawn as 3D text; the screen is the product's real interface (a capture on the device, or the screen rebuilt in code at the same size, as here with a canvas).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them. The scene reads `--bg`, `--fg` and `--accent` from the page (backdrop and floor, device body, click ring); the logo SVG and the screen keep the product's own colours.
- Copy `references/vendor/anime.umd.min.js` and `references/vendor/motion-kit.js` to `artifacts/<name>/vendor/` (byte copies). Three.js loads from the pinned CDN import map in the page, as `references/threejs.md` describes; it is not copied.
- The camera is a plan: `MokunMotion.space(div, { fov })` gives the poses (`cam.set`, then `cam.to(null, seconds, pose)` in time order) and `render(t)` reads `cam.pose(t)` to place the Three.js camera. Poses are `target`, `distance`, `yaw`, `pitch`, `roll`; heights are written with `at(x, y, z)` (y up). `references/motion-depth.md` has the moves.
- `MokunMotion.clock(tl, draw, seconds)` calls `draw(t)` from the timeline, so every WebGL frame — floating, the click ring, the screen change, the logo pop — is a pure function of time. Keep new motion inside `moveObjects(t)`; do not start a render loop or tween Three.js objects directly. `MokunMotion.ready(promise)` holds the first frame until Three.js, the fonts and the screens are in.
- The type is DOM over the canvas (sharp, editable). A property tweened twice on one element gives the later tween only its end value; entrances start hidden in CSS.
- Without WebGL the styled `.fallback` frame with the product name stays visible.

**Rules.** Light with dark parts (metal reads as metal), a floor and wall that do not end, layers at three distances, a small shadow under every object; every camera move has a subject and ends on something; no dark slab filling the frame — look at frame 0 and the middle of the swing.
