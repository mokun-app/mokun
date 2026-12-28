# Anime.js timelines

Use Anime.js 5 when a piece has many sequenced beats, needs exact overlaps or must show the same frame
at any time. Pages here use the bundled copy plus the motion kit (global `MokunMotion`); never a CDN
link. Only the current API exists: `createTimeline`, `animate`, `stagger`. The older `anime({ targets,
easing })` and `anime.timeline()` do not.

## Load

The animation skill's film starter already loads both; any other page copies them once into the artifact
folder, byte for byte:

- `read_skill_file path=references/vendor/anime.umd.min.js to=artifacts/<name>/vendor/anime.umd.min.js`
- `read_skill_file path=references/vendor/motion-kit.js to=artifacts/<name>/vendor/motion-kit.js`

```html
<script src="vendor/anime.umd.min.js"></script>
<script src="vendor/motion-kit.js"></script>
```

```js
const { createTimeline, stagger } = anime;
const tl = createTimeline({ autoplay: false }); // times in ms
tl.label("scene:intro", 0);
tl.add("#title", { y: [40, 0], opacity: [0, 1], duration: 600, ease: "outExpo" }, 0);
tl.add(".chip", { opacity: [0, 1], duration: 400 }, stagger(60, { start: 300 }));
tl.label("scene:proof", 4000);
tl.add("#card", { x: [-80, 0], opacity: [0, 1], duration: 700 }, 4000);
tl.add({ duration: 1500 }); // closing hold
MokunMotion.register(tl); // last line of the build
```

Keep `data-duration` on `<html>` as a first guess; the kit overwrites it from the timeline.

## One timeline

- **Time units differ.** Anime.js: milliseconds (durations, positions, `tl.seek`, `tl.duration`).
  `MokunMotion` helpers: seconds. Convert at the seam: `MokunMotion.beat(2, 120) * 1000`.
- **One paused timeline per page**, every beat on it with `tl.add(targets, params, position)`;
  `tl.set(targets, params, position)` and `tl.call(fn, position)` for jumps. A separate `animate()`
  runs on its own clock and is not seeked by the export: do not use it for anything in the film.
- `MokunMotion.register(tl)` last: it plays the timeline, sets `data-duration` from it and lets the
  export seek any frame. A loop is `register(tl, { loop: true })`, never `loop: true` on the timeline.
- **Positions:** a number is absolute ms; `"+=300"` after everything so far; `"<"` at the previous
  beat's end; `"<<+=120"` 120 ms after the previous beat's start; `"scene:proof+=250"` from a label;
  `stagger(60, { start: 300 })` spreads a list of targets across positions. Place from the beat map, not
  from guesses.
- **Scenes** are labels named `scene:<id>`; cuts, captions and the score read them.
- **Closing hold:** `tl.add({ duration: ms })` last, so the length includes it. An idle loop inside it
  is finite and counted as in the `loop` trap below; `loop: true` on a tween makes the piece endless.
- Values: `[from, to]`, `{ from, to, ease }`, a keyframe list `y: [{ to: -20, duration: 200 }, { to: 0, duration: 300 }]`,
  units in strings (`y: ["110%", 0]`, `clipPath: ["inset(0 100% 0 0)", "inset(0)"]`). Short transforms: `x`
  `y` `z` `scale` `rotate` `skewX`. A function value gets `(el, i)`.
- Lists: `delay: stagger(40, { from: "center" })` or a grid `stagger(30, { grid: [cols, rows], from: "center" })`.
  `from: "random"` needs `seed`.
- Text: `anime.splitText("#h1", { chars: true })` gives `.chars` and `.words` at once; animate them like any
  list. Do not ask for `lines` (it splits again after fonts load and on resize); break lines yourself.
- SVG: `anime.svg.createDrawable("path")` returns strokes that start undrawn; animate `draw: "0 1"`.
  `d: anime.svg.morphTo("#target")` morphs a path into another.

## Counters

A number that counts is a tween on the timeline, like any other beat:

```js
tl.add(
  "#count",
  { innerHTML: [0, 1200], modifier: anime.utils.round(0), duration: 2000, ease: "outExpo" },
  3200
);
// or: const o = { v: 0 }; tl.add(o, { v: 1200, duration: 2000, onUpdate: () => (el.textContent = Math.round(o.v)) }, 3200);
```

The timeline gives every time the same number, so the preview, a seek and the export agree. A counter
driven by `performance.now()`, `Date.now()`, `setInterval` or `requestAnimationFrame` cannot be
seeked and breaks the export (the film check reports it): it is never "expected for a counter".

## Easing

Strings: `outExpo` (default entrance), `outCubic`, `outQuart`, `inOutQuad`, `inOutCubic`, `inOutSine`,
`inQuad` (exits), `outBack(1.6)` (small pop), `outElastic(1, 0.4)`, `outBounce`, `linear`; `out(3)` is a
power-3 ease-out. The default ease is `out(2)`, not linear:
say `"linear"` for conveyors. Springs: `ease: MokunMotion.spring({ damping: 12 })` (ends exactly at 1;
the tween's `duration` is the settle time; stiffness 100 by default, damping 7 is bouncier, 20 plain).
Anime.js's own `anime.spring({ bounce: 0.5 })` sets the tween's length itself and ignores `duration`;
`.stretch(800)` on it makes that 800 ms.

## Kit helpers (pure functions of time)

- `MokunMotion.random(seed)` returns a seeded generator `() => 0..1`. `anime.utils.random` is unseeded,
  and with its `seed` option it returns the same number on every call.
- `MokunMotion.beat(n, bpm)` returns n beats in seconds.
- `const cam = MokunMotion.camera(world, { width: 1920, height: 1080 })`, then
  `cam.to(tl, 3.2, { fit: "#panel", pad: 80, duration: 1.1, ease: "inOutExpo" })`: a 2D camera on one world
  element (`references/motion-rhythm.md`). Give the fixed stage size, or it takes the window's. Layout is
  measured when `cam.to` runs, so call it after fonts are ready, and call moves in time order.
- `const cam = MokunMotion.space(world, { perspective: 1600, width, height })`, then `cam.set(pose)` for
  frame zero and `cam.to(tl, at, pose)` per move: a CSS 3D camera (`references/motion-depth.md`).
- Reduced motion is handled by the kit (it shows the final frame); keep that frame a complete composition.

## Canvas

A canvas is drawn from the timeline's time, never from its own loop. `MokunMotion.clock(tl, draw, seconds)`
adds a clock to the timeline and calls `draw(t)` with the film's time in seconds on every frame, in the
preview, after a seek and in the export; `draw` must be a pure function of `t`. Make seeded random values
once, outside it, and give the clock the film's length (`tl.duration / 1000` after the last beat):

```js
const ctx = document.getElementById("dots").getContext("2d");
const rand = MokunMotion.random(7);
const dots = Array.from({ length: 60 }, () => ({ x: rand() * 1920, y: rand() * 1080 }));
const draw = (t) => {
  ctx.clearRect(0, 0, 1920, 1080);
  for (const d of dots) ctx.fillRect(d.x, (d.y - 40 * t + 1080) % 1080, 6, 6);
};
MokunMotion.clock(tl, draw, tl.duration / 1000);
```

The film starter carries this example. Use the `t` it passes: `tl.currentTime` is rounded to whole
milliseconds, so a canvas drawn from it is slightly off at 60 fps. A `requestAnimationFrame` loop
started in `onPlay`, `Date.now()` or `Math.random()` in a draw function gives a different picture for
the same time and breaks the export.

## Sound

Declare it; the page never plays or loads audio. Declarations go before `register`; the preview plays
the runtime's render of them in step with the timeline, and every MP4 and WebM export carries it (GIF is
silent). A page that declares nothing exports silent.

- `MokunMotion.sfx(name, atSeconds, { gain?, pan? })`: a hit on the frame its picture lands (the sound
  of a riser or whoosh ends on that time). Names: `pop` `tick` `click` `whoosh` `whip` `thud` `impact`
  `paper` `stamp` `ding` `chime` `sparkle` `count` `riser` `draw` `type` `boing` `slide` `hit` `subdrop`
  `reverse` `glitch` `shutter`. An unknown name is dropped.
- Music, one of: `MokunMotion.music({ style, bpm, drop?, ending? })`, or an ABC score
  `<script type="text/vnd.abc" id="mokun-score">X:1 …</script>` whose `!mark:<scene-id>!` decorations
  land on the `scene:<id>` labels. Styles: `mallet` (friendly explainer, the default) `pulse` `lofi`
  `funk` `trap` `chiptune` `ambient` `piano` `cinematic` `pizzicato` `acoustic` `guofeng` `synthwave`; a
  product word (`devtool` `ai` `hardware` `consumer` `cute` `creative` `game` `data` `explainer` `calm`
  `guofeng` `hype`) picks one; `style:variant` such as `acoustic:ukulele` or `pulse:dark`. `drop` is a
  scene id (or seconds) that gets the peak; `ending` is `ring`, `button` or `stop`.
- `MokunMotion.beat(n, bpm?)` is n beats in seconds (the bpm of the music or score): place cuts and hits
  on the grid, `sfx("impact", MokunMotion.beat(8))`.
- Keep hits sparse: one per beat of the story, not per element. The preview starts the sound after the
  viewer's first click or key press.

## Traps

- **`loop: n` repeats n MORE times**, so the tween plays n + 1 times: a 1000 ms tween with `loop: 2`
  lasts 3000 ms. For a pulse or breathing hold of exactly L ms, use `duration: d, loop: L / d - 1,
alternate: true` (L a multiple of d; `d: 800, loop: 4` fills 4000 ms) and place it at the hold's start;
  the timeline length follows from it, so compute the film's length from the beats, not from n.
- **Positions below 0 do not shift the timeline.** A caption placed at `-120` is already partly in at
  frame 0. Clamp computed positions with `Math.max(0, t)`.
- **Before its tween starts, an element shows its first `from` value, or its CSS state if the tween has
  none.** `opacity: [0, 1]` at 8 s hides it from 0 s; `opacity: 1` at 8 s leaves it as CSS drew it, so
  hide that one in CSS or write `[from, to]`.
- **A tween with only an end value reads its start from the page while you build.** That is right when
  beats are added in time order and wrong when a later beat is added first. Out of order, or when unsure,
  write `[from, to]`; then seek to a frame just after each scene cut and look.
- **Two tweens of the same property on one element must not overlap**: the later one cuts the earlier
  off where its own motion starts (after its `delay`).
- **Cut scenes with `opacity` only.** Seeking back restores numeric values, but not a `visibility`,
  `display` or class that `tl.set` wrote, nor what a `tl.call` did: after the scrubber, a replay or a
  reload the film shows the wrong scene or none, while a forward-only video export still looks right.
  Hide a cut-away scene with `tl.set(scene, { opacity: 0 }, t)`; if a scene must stop taking clicks,
  give it `pointer-events: none` in CSS.
- **Centre with a wrapper; animate the inner element.** Anime.js writes the whole `transform` of an
  element it moves, so a stylesheet `translate(-50%, -50%)` on that element is gone at the first tick
  (and `scale` / `x` / `y` then act from the wrong place). Never put a centring transform on an animated element:

  ```html
  <div class="center"><h1 class="title">Headline</h1></div>
  ```

  ```css
  /* never animated */
  .center {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }
  ```

  ```js
  tl.add(".title", { scale: [0.9, 1], opacity: [0, 1], duration: 700 }, 0); // the inner element
  ```

- **Randomness is seeded**: `MokunMotion.random(seed)`, never `Math.random()`.
