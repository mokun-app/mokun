# Techniques: the vocabulary

Every motion means something. Pick a technique for what it says, not because it looks advanced.
Each entry: **says** (the meaning), a recipe where one helps, what breaks it.

Recipes assume one paused Anime.js timeline `tl` plus the kit (`references/animejs.md`), time-driven and
seekable: no CSS transitions, timers or `Math.random`. Timeline positions and durations are
milliseconds, kit helpers take seconds. CSS or canvas pieces compute state from time the same way
(`references/video-export.md`).

## Two helpers

- `MokunMotion.spring({ damping, stiffness })` is a closed-form spring ease (stiffness defaults to 100, so
  `damping: 12` is a small overshoot, `7` playful, `20` a plain settle; at other stiffness the ratio is
  `damping / (2 * sqrt(stiffness))`). Use `ease: MokunMotion.spring({ damping: 12 })`; the beat's `duration`
  is the settle time (400–700 ms for UI).
- `const rnd = MokunMotion.random(seed)` is a seeded generator (`rnd()` is 0 to 1) for particles, glitch,
  shake and grain.

## Timing and easing

- **Ease-out (`outExpo`, `outQuart`).** Says: arrived with intent. Default for entrances, 500–900 ms.
  Most travel is in the first third, so the hit goes on the frame it visually lands (30–40 % in).
- **Spring.** Says: responsive, physical, alive. UI reacting to a click, things landing. Breaks when
  everything bounces (reads as a template) or a precise brand gets overshoot.
- **Ease-in-out (`inOutCubic`, `inOutQuart`).** Says: a deliberate move A to B. Camera and repositioning, never entrances.
- **Linear.** Says: mechanical, time passing. Tickers, conveyors, rotating rings, counters showing a rate.
- **Anticipation.** Says: get ready. A 2–6 % move against the direction 0.1–0.15 s before:
  `tl.add(el,{x:-8,duration:120,ease:"inCubic"},t-120).add(el,{x:600,duration:500,ease:"outExpo"},t)` (`t` in ms).
- **Stagger.** Says: many, and a set. 30–60 ms between UI items, 15–25 ms between letters, from the
  point of cause (`stagger(40, { from: "center" })`, the click). Breaks when a 12-item stagger outlasts its beat.
- **Hold.** Says: this matters, read it. About 0.25 s per short word plus 0.5 s. A still frame with
  nothing to read is dead time.
- **Start from a dot.** Says: something will pay off. One dot breathing on an empty ground becomes
  the subject and returns as the full stop or a match-cut anchor. Close to a cliché: use the
  product's own mark (a cursor, a pixel, a seed).
- **On the beat.** Says: composed, not generated. Place events on a grid (`n * 60 / bpm`); faster
  sections use fewer beats per event, not a faster tempo.

## Entrances and exits

- **Mask reveal.** Says: precise, editorial. Wrap each line in `overflow:hidden`, animate the inner from
  `y: ["110%", 0]`, `outExpo`, staggered by line. The premium headline default.
- **Scale from zero on a spring.** Says: popped into existence. Icons, chips, dots:
  `tl.add(el,{scale:[0,1],duration:500,ease:MokunMotion.spring({damping:9})},t)` with
  `transform-origin` at the cause (in CSS).
- **Draw on.** Says: being made or traced. SVG stroke: `anime.svg.createDrawable("path")` starts the stroke undrawn, animate
  `draw: "0 1"`. Routes, underlines, chart lines.
- **Type on.** Says: typed live. Characters by time, `n = Math.floor((time - t0) * cps)`, with an
  irregular rhythm (a hold every 2–3 characters), fixed lines so nothing reflows, caret on.
- **Wipe.** Says: replace, reveal beneath. `clip-path: inset(0 100% 0 0)` to `inset(0)`, following reading order or the cause.
- **Blur-in.** Says: dreamy, focus. Generic as a default entrance; use it when the meaning is focus.
- **Exit faster than entrance.** Enter 0.5–0.9 s, leave 250–400 ms with `inQuad`.

## Continuity devices (instead of cuts)

Why the best films feel like one take. Plan one per transition.

- **Shared element.** Says: the same thing in a new context. Build both states, interpolate one
  element's box (position, scale, radius) while its contents swap with their own short mask.
- **Morph.** Says: one idea becoming the next. A pill grows into a loader, a check, an island. For UI
  animate box and radius, not paths; for paths interpolate equal-point polygons.
- **Flood and contract.** Says: commitment, new chapter. A colour grows from an object to fill the
  frame (0.3–0.35 s, overscaled past the farthest corner), holds a beat, contracts into the next object.
- **Nested reveal.** Says: this film was made by the product. Open on the finished result, pull back
  to show it inside the player, editor or chat. Once per film.
- **White flash cut.** Says: a beat of light, next chapter. 2–3 frames at a cut; twice per film at most.
- **Push-through.** Says: go deeper. Push the camera into a screen, a letter's counter, a dot until
  it is the next world, which is laid out inside it.
- **Match cut.** Says: these two are alike. Cut between shots whose shape, position or motion match.
- **Whip.** Says: fast, next. A 0.15–0.25 s move with directional blur arriving already moving.
- **Hard cut on the beat.** Says: a punch (a crossfade says time passing and is usually the weakest transition). Only on an exact beat, onto a frame that reads at once;
  never onto a still frame.
- **Colour-field flip.** Says: new chapter, hard and clean. Black/white (or brand colour) for a beat,
  the next scene draws on the new ground. Overused when every section flips.
- **Collapse into the mark.** Says: all this is one thing. The parts fold into the logo's geometry;
  needs a logo the content can honestly become.

## Camera

One world and one camera: every shot is laid out somewhere inside `#world`, and the camera is that
element's transform. The kit does the fitting, in seconds:

```js
const cam = MokunMotion.camera(document.querySelector("#world")); // the stage-sized element holding the scene
// target: an element positioned inside #world
cam.to(tl, 3.2, {
  fit: document.querySelector("#panel"),
  pad: 120,
  duration: 0.8,
  ease: "inOutExpo"
});
```

Scale the cursor with the camera. Moves never reverse mid-scene; reading moments sit still or drift.

- **Push in.** Says: look closer, evidence. Needs a target that rewards it. **Pull back.** Says: part
  of something bigger; the wider frame must show new information.
- **Auto-zoom to the work.** Says: follow the action. 1.6–3x to the cursor's area per step; never in and out back to back.
- **Drift.** Says: alive, premium. A 1–3 % slow linear push during a hold.
- **Parallax.** Says: depth. Layers at different rates (foreground 1.3x, background 0.6x).
- **3D orbit / dolly.** Says: a real object. Three.js: move the camera on an arc. CSS: `perspective`
  on the stage, `rotateX/Y` on a world element.
- **Interface in space.** Says: built, with more behind it. Real interface cut into layers at
  different `translateZ` (`transform-style: preserve-3d`), camera swings round, layers collapse flat.
- **Card wall / carousel.** Says: scale, many of these. Cards on a 3D plane; move the camera, not the cards, then push into one.
- **Shake.** Says: weight. 2–6 px decaying over 0.2 s on the impact, offsets from `MokunMotion.random`; once or twice.
- **Rack focus.** Says: attention moves. Blur the old subject, sharpen the new (`filter: blur()` on layers, 0.4–0.6 s).
- **Speed ramp.** Says: this moment matters. Fast, near-stop at the key frame, fast out (a custom ease).
- **Freeze frame.** Says: stop, look. Everything halts on a hit, a label slams in, motion resumes.

## Typography in motion

- **Weight / width axis.** Says: the word is alive. `font-variation-settings` 300 to 900 on the beat.
- **Scale slam.** Says: THIS. Enter at 140–200 %, land at 100 % on `outExpo` or a spring, maybe a 2 px shake.
- **Word by word.** Says: rhythm, manifesto. One word per beat, replacing or stacking.
- **Accordion squeeze.** Says: gathering into a mark. Letters move toward a point while width follows.
- **Pill highlight.** Says: the key phrase. A rounded rect grows behind 1–3 words in the accent, 0.3 s; once or twice.
- **Text reel.** Says: many, at scale. Words scroll behind one fixed word; land on the one that matters with a spring.
- **Strike-through and replace.** Says: the old way is over. One reversal per film.
- **Punctuation as a character.** Says: crafted, with a voice. The full stop becomes the brand's shape; one device per film.
- **Text on a path.** SVG `textPath`, animate `startOffset`. **Type as container.** Images or video
  masked inside letterforms (`background-clip: text`).
- **Scripts.** Split text by grapheme, not `split('')`; CJK type needs a font with every glyph and looser line height.

## Shape and material

- **Squash and stretch.** Says: mass. Scale x/y inversely on impact (1.2 by 0.8), recover on a spring.
- **Overlap and follow-through.** Says: physical. The label settles 60 ms after its card; a tab
  indicator's leading edge runs ahead of its trailing edge.
- **Goo.** Says: liquid, merging. SVG `feGaussianBlur` then `feColorMatrix` alpha threshold, sharp source on top.
- **Liquid glass.** Says: premium consumer. Each glass element holds a clone of what is behind it,
  displaced with `feDisplacementMap` at three slightly different scales (chromatic edges) plus a rim
  highlight. `backdrop-filter: url()` misreads displacement maps in Chromium; clone the scene.
- **Grain.** Says: film, warmth. A seeded noise canvas at 3–6 % opacity, re-seeded from the time.
- **Light sweep.** Says: polish, "new". A narrow band crosses a logo once (0.6–0.9 s, `inOutQuad`).
- **Impact rings, burst lines.** Says: the accent, drawn. Divisive; only on the one or two biggest hits.
- **Text to particles.** Says: emergence from noise. Sample points from text on a canvas
  (`getImageData`), seeded starts, animate to the target. Teasers and generative pieces, never body copy.
- **Particle burst / gather / orbit.** Says: energy, coming together. The most common effect in
  measured galleries, hence generic: give particles meaning (letters, the product's icons) or skip it.
- **Idle life.** Says: alive, waiting. A held subject keeps a tiny loop: blink, float, breathing glow.
- **Glitch.** Says: digital, broken. 2–4 frames of seeded slice offsets and RGB split; twice becomes noise.
- **Glow.** Says: energy, AI. Often unwelcome on UI and text; fine on a final wordmark, rim light,
  and dark grounds where light is the content (terminal, neon).

## Data

- **Count up.** Says: it grew to this. Animate a counter (`modifier: anime.utils.round(0)`), land with a hit, `font-variant-numeric: tabular-nums`.
- **Bars grow from zero.** Says: comparison. Zero baseline, staggered, the hero bar last in the accent.
- **Price anchor flip.** Says: the difference is absurd. The old number holds, the new slams in beside it.
- **Line draws, then the point lands.** Says: trend and this moment. Draw the line, pop the latest point with a label.
- **Chart morph.** Says: same data, new view. Bars to dots to line; keep identity per datum.

## Product UI

- **Cursor choreography.** Says: a real person, and it works. Eased curves, decelerating into
  targets, about 1.5x on hover, 10–15 % smaller on press, a ripple; clicks change state on the same frame.
- **Prompt receipt.** Says: you can make this too. The prompt or code stays on screen beside the result.
- **Chat-bubble stack.** Says: live conversation. Bubbles spring in from below and push older ones up; the newest takes the accent.
- **Completion receipt.** Says: the promise is kept. Progress 1/6 to 6/6, a ring to 100 %, a check that pops: the peak of a UI film.
- **UI state springs.** Each state change is a spring on the property that changed; nothing else moves.
- **Rebuild, do not screenshot.** Rebuilt HTML/CSS UI stays sharp at any zoom and can morph. A real
  screen recording is fine when the real product is the point; a still screenshot panned around fails.
- **Split compare.** Says: before and after. Side by side or wiped, identical except the thing compared.

## Finishing

- **Motion blur.** Says nothing; removes the strobing that marks animation as cheap. Blur fast
  movers along their axis or slow the move.
- **The editor on screen.** Says: made, and adjustable. Keyframes, curves, a playhead, live readouts as content.
- **Leader-line callout.** Says: this exact part. Draw a thin line to a small caps label, then type the label.
- **HUD chrome.** Says: a system. Corner brackets, timecode, labels (`01 — EASING`) in small monospace caps.
- **60 fps** for fast UI and showreels; 24–30 for story and documentary.
- **Seamless loop.** Says: an object, not an ad. The last frame equals the first, cursor and
  velocity included. Ways back: reset with state kept, a varied repeat, rewind. Compare stills of the seam.
- **Chapter counter.** Says: a set, and you know where you are. `01/08` in a fixed corner, ticking on each cut.
