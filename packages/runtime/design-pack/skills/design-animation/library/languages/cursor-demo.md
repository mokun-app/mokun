# Cursor demo

Says: it exists, it works, this is exactly how you use it. · Best for: a workflow or feature with a real interface worth seeing.

A rebuilt product interface driven by a cursor (or a finger) doing real clicks, drags and typing, with a camera that moves to wherever the work happens. Credibility comes from the real UI and visible cause and effect. Avoid it when the product has no interface (use `library/languages/mechanism.md` or `library/languages/system-diagram.md`) or the UI is generic CRUD (lift one number or sentence out instead: `library/languages/data-story.md`, `library/languages/kinetic-type.md`).

## Look

- The product's own background (or one shade off), its type and colours, one accent for the thing being demonstrated. Real copy, labels and numbers; collect the real logo, screenshots and tokens before drawing.
- Rebuilt in HTML/CSS and crisp at 3x zoom. Device frames only when the platform matters. Soft shadows lift panels off the canvas; no glow on UI text.

## Motion

- Camera: one eased move per step, 1.6-3x on the work area, then out to re-establish. Never zoom in and out back to back; never reverse a move mid-step. `inOutExpo` or `inOutQuart`.
- Cursor: glides that decelerate into the target (`outQuart`), hover growth x1.3-1.55, press shrink -15 %, a ripple on click. The click and the state change share a frame.
- UI changes are springs on exactly the property that changed (spring ease: `library/techniques.md`).
- Tempo: short moves (0.3-0.8 s), long reads (1-2.5 s); the piece speeds up between steps, not while the viewer reads. See `references/motion-rhythm.md`.
- Shape of a 20 s demo: product settles in (2 s) -> cursor glides to the input and the camera pushes to 2.2x -> typing -> send, message flies into the thread -> response streams, push to the result 1.8x -> read hold with the key phrase highlighted -> pull back to the name and mark.

## Build

- Lay the whole product out once at 1x inside a `#world` element; every step is a pose of that element: `scale s` and translate so the target centre `(cx, cy)` lands mid-frame (`x = W/2 - cx*s`, `y = H/2 - cy*s`, `transform-origin: 0 0`); `MokunMotion.camera(world)` computes it: `cam.to(tl, atSeconds, { fit: targetEl, pad, duration })` on the one timeline. Scale the cursor by `1/s` if it should keep its size.
- Cursor: one absolutely positioned SVG arrow inside the world, moved along a list of `{at, x, y, press}` waypoints with `outQuart` beats.
- Typing: from a fixed per-character time table, `text.slice(0, n(t))`, caret on, on fixed-width lines so nothing reflows. Streaming replies reveal by word (25-40 ms per word) behind a short mask per line.
- Compress waits with a visible "working" state instead of showing dead time; focus hand-offs between areas are in `library/techniques.md`.

## Pitfalls

- A screenshot panned around instead of a UI being used. (A genuine screen recording of the real product is fine; see `library/languages/talking-head.md` for footage.)
- Every step at the same zoom and speed: it reads as a template.
- The result appearing in the same frame as the click (implies fake speed).
- Text unreadable at the zoom the camera stops on; invented features or numbers in a real product's UI.
- Pairs well with: kinetic-type for the closing claim, data-story when the result is a number, continuous-morph between product areas.
