# 3D object

Says: tangible, premium, real, crafted; depth gives value. · Best for: hardware, physical products, logos and numerals as monuments, premium launches, spatial data.

A hero object or an interface in space: lit, orbited, assembled, exploded. Avoid it when the message lives in UI text (3D makes text hard to read). Camera rules shared by both routes: `references/motion-depth.md`.

## Look

- One hero object, soft studio light (key + rim + bounce), contact shadow, honest materials. Matte, paper-model or clay looks avoid uncanny realism and render fast.
- Wireframe variant: monochrome objects with leader-line callouts that assemble, then collapse into the logo's shape; silent-safe, 12-22 s.
- Small mono labels for specs (`18-HOUR PLAYBACK`). Flat-to-3D: a 2D logo, map or chart extrudes into space.
- A hardware-launch arc: close-up of one material detail -> the hero object -> exploded view of the internals -> the lineup in colourways -> the variant grid with the name -> wordmark; cuts about every 1.5 s.

## Motion

- Camera on arcs: slow orbit, dolly in, a reveal from below, parallax against foreground props. `inOutCubic` orbits of 2-4 s; quick snaps on beats (`references/motion-rhythm.md`).
- Assembly, explode, rotate to reveal facets (a cube whose faces are styles). Depth of field guides focus.

## Build

Pick a route:

- **CSS 3D, the interface as layers in space.** A `.stage` with `perspective: 1400px`, a `.world` with `transform-style: preserve-3d`, and layers (screenshots, crops, rebuilt pieces) at different `translateZ`. The camera is the world's transform: drive it with `MokunMotion.space(world, { perspective, width, height })` and `cam.to(tl, at, pose)` on the one timeline (`references/motion-depth.md`), pivoting on the target. Text stays sharp at any distance; light and materials are weak (it is paper in space). Land by collapsing the layers flat onto the real layout.
- **Three.js, objects in a studio.** Follow `references/threejs.md` for loading. Build a studio (a matte floor or cyclorama, a key light with soft shadow, a rim light, a hemisphere fill), the product's real screenshot as a texture on a device mesh, and its logo SVG extruded (`SVGLoader` -> `ExtrudeGeometry` with a small bevel). One camera on a spherical orbit around a target; render from the timeline's time (a proxy value `t` written in `onUpdate`, or `tl.currentTime / 1000`), never from accumulated state. For short UI labels, put a DOM layer over the canvas.
- A film may use both: a 3D opening on the logo, then the interface in space.

## Pitfalls

- Default grey lighting; plastic materials.
- A camera spinning with no target, cutting through the object or ending on empty space.
- Text placed in 3D where it cannot be read.
- Pairs well with: kinetic-type, card-montage (one world moment), generative-field.
