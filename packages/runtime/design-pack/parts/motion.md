# Motion

Motion on a page, a slide or an animation piece should behave like objects with weight, not like
numbers changing. Read this before writing any animation.

## Rhythm

- Give a sequence a shape: a calm start that lets the eye settle, a faster middle that shows the
  substance, one peak, then a still ending held long enough to read. Even pacing reads as
  machine-made; constant high density has no moment anyone remembers.
- Hold about half a second before a key result appears, and end on a held frame or a hard cut —
  not a slow fade to nothing.

## Easing

- Never `linear` and rarely plain `ease` for things that move. Default for entrances:
  `cubic-bezier(0.16, 1, 0.3, 1)` (fast start, soft landing; `outExpo` on an Anime.js timeline). Small pops and toggles:
  `cubic-bezier(0.34, 1.56, 0.64, 1)` (slight overshoot; `outBack(1.6)`). Continuous paths: ease-in-out (`inOutQuad`).
- Pair opacity with a short movement (`translateY(12px)` → 0) so an entrance has a direction;
  stagger lists by 30–60 ms per item instead of revealing everything at once.
- A focus change moves attention with more than opacity: dim _and_ soften what recedes, sharpen
  what comes forward.
- Show the process rather than a magic result: a value counting up, a chart drawing in, text
  arriving in chunks — never one character at a time on a timer.

## Pitfalls that break animations

1. **Positioning:** every parent of an absolutely positioned element gets `position: relative`,
   or the child measures from the wrong box.
2. **Glyphs:** every character you animate must exist in the chosen font; rare symbols (⌘, ⏎,
   ␣) and emoji render as boxes — build them from styled elements instead.
3. **Counts:** when the number of items comes from data, derive the grid from it
   (`grid-template-columns: repeat(var(--cols), 1fr)` set from script) instead of a fixed number.
4. **Scene changes:** cross-fade overlapping scenes; a gap of more than ~0.3 s of empty frame
   reads as broken.
5. **Seekable state:** compute the frame from time (`render(t)`) instead of chaining timeouts, so
   pausing, scrubbing and replay give the same picture; reset any "fired once" flags on replay. A paused timeline does this for you.
6. **Fonts before measuring:** wrap layout measurement in `document.fonts.ready.then(…)` plus one
   `requestAnimationFrame`, or positions are computed with the fallback font.
7. **Frame zero:** the first frame is a complete, meaningful picture — previews and thumbnails
   often capture it.
8. **No fake player chrome** (progress bars, timecodes) drawn into the piece; and no colors
   hard-coded on elements that sit on scenes with different backgrounds — use tokens that adapt.
9. **Respect reduced motion:** under `@media (prefers-reduced-motion: reduce)` show the final
   state or a gentle fade, never a spinning or sliding sequence.

## Performance

Animate `transform` and `opacity` only; avoid animating layout properties (`width`, `top`,
`margin`) and large `filter: blur()` areas. Use `requestAnimationFrame` for script-driven motion
and stop loops that are off screen.
