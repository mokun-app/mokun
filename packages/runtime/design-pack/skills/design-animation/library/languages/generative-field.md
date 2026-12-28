# Generative field

Says: intelligence, emergence, scale, mood; feeling over facts. · Best for: AI model launches, music, brand mood pieces, backgrounds and loops, logo formations from particles.

Particles, flow fields, point clouds, noise, shaders, glowing gradients: abstract images of intelligence and energy. Avoid it where it would replace showing the product, and avoid the cliché (blue particles forming a brain) unless there is a specific idea.

## Look

- One rule generates the image (a field, a formation, an attractor) and it evolves with time. Particles form meaningful shapes (the logo, a number, a word) and dissolve.
- Restrained palette: one hue family plus white. Additive blending only where light is the point; elsewhere normal blending on a dark ground.
- Every frame should have a focal area, not uniform dust.

## Motion

- Slow drifts and dollies through the field; formations resolve on the beat with `inOutExpo` (`references/motion-rhythm.md`). Let energy build, then release into the formation and hold it.

## Build

- Determinism first: positions are `f(seed, t)`, never accumulated state, so a seek, a replay and an export all show the same frame. Seeds from a small seeded generator, not `Math.random()`.
- Canvas 2D up to about 20k particles; beyond that WebGL points or a shader in Three.js (`references/threejs.md`).
- Flow field: angle = `noise(x*k, y*k, t*s)` (implement a small simplex or value noise with a fixed permutation table); trace short streamlines per frame instead of integrating over time.
- Formation: each particle has a start (field) position and a target (sampled from a logo path, text rendered to an offscreen canvas, or a lattice); position = mix(start, target, ease(progress - delay_i)), with a seeded per-particle delay.
- Draw with `MokunMotion.clock` (`references/animejs.md`, Canvas): it passes the timeline's exact time in seconds. Not from `performance.now()`, and not from `tl.currentTime`, which is rounded to whole milliseconds.

## Pitfalls

- Random noise with no form.
- The brain/galaxy cliché.
- A simulation that depends on frame rate, so renders differ from the preview.
- Text and logos unreadable because particles are too sparse or too small at the final hold.
- Pairs well with: `library/languages/kinetic-type.md` for the line the field resolves into, `library/languages/3d-object.md`.
