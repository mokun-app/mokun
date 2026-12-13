# three.js scenes

`references/threejs-starter.html` is a working scene to start from: copy it into the artifact and
change the subject, materials and camera. It shows the parts every scene here needs.

- **Load:** an import map for a pinned version on the usual CDN —
  `https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js` and
  `…/three@0.170.0/examples/jsm/` for add-ons (`OrbitControls`, `RoundedBoxGeometry`,
  `RoomEnvironment`). Never an unpinned `latest`, never a second copy of three.js.
- **Geometry from code:** primitives, `LatheGeometry` for turned shapes, `ExtrudeGeometry` from a
  `Shape` (logos from SVG path data with `SVGLoader.parse` on an inline string),
  `RoundedBoxGeometry` for products. No remote models, textures or HDR files — the preview cannot
  load them; generate textures on a `<canvas>` (`CanvasTexture`) and use `RoomEnvironment` with
  `PMREMGenerator` for reflections.
- **Color from the design system:** read the page's tokens once with `getComputedStyle`
  (`new THREE.Color(value)`), set `renderer.outputColorSpace = SRGBColorSpace` and ACES tone
  mapping; the scene background and floor use the canvas and surface roles, the subject the accent.
- **Light:** a key light that casts a soft shadow, a fill (hemisphere) and a rim light; a
  `ShadowMaterial` floor so the object sits somewhere.
- **Time, not frames:** `renderer.setAnimationLoop((ms) => render(ms / 1000))` and a `render(t)`
  that computes every moving value from `t` — one full idle turn per `data-duration` seconds on
  `<html>`, so the loop and the video export are seamless (see `references/video-export.md`).
  Randomness from a seeded generator only.
- **Interaction:** `OrbitControls` with damping and distance limits, arrow keys, a reset control
  that appears on hover or focus; idle motion stops while the user drags and under
  `prefers-reduced-motion`.
- **Robust:** cap the pixel ratio at 2, resize with a `ResizeObserver` on the container, and keep a
  styled static frame in the markup that hides only once the renderer started — a failed script
  never leaves a blank page.
