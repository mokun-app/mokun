# Data story

Says: here is the evidence; it changed; this is the turning point. · Best for: a number, trend, comparison or result; milestone posts; earnings or growth explainers.

Charts draw, bars grow, counters roll, a dashboard turns into a story. Avoid it when the numbers are invented for decoration (never fake data in a real company's film) or when there is one number and nothing to compare it with (use `library/languages/kinetic-type.md` for a single figure).

## Look

- The brand's chart palette, or a neutral base plus one accent for the hero series. Gridlines at 10-15 % contrast; axis labels at least 32 px at 1080p so they read on a phone.
- The question comes first, the chart second ("Why does the dock run empty by 8:15?").
- A source line on screen. Fictional data carries an "illustrative" badge.

## Motion

- Draw the line at a steady rate (`inOutQuad`), then land the point that matters with a label and a small spring hit (`library/techniques.md`).
- Count-ups land on the exact number on a beat; tabular figures so the width does not jitter.
- Chart morphs keep each datum's identity: bars -> dots -> map pins, same ids all the way.
- Highlight by dimming the rest to 20-30 % rather than adding arrows.
- Push into the turning point, pull back for context. Give every chart at least 2 s of readable hold after it completes (`references/motion-rhythm.md`).

## Build

- Keep the data in one JS object and compute every label, axis and count from it, so an edit never leaves a stale number.
- Charts as inline SVG: bars as `rect`s with `transform-origin` at the baseline and a `scaleY` beat; lines as paths drawn with `anime.svg.createDrawable` (`draw: "0 1"`); a count-up as a proxy beat `{v: [0, n]}` with `onUpdate` writing `Math.round(v)` formatted with `Intl.NumberFormat`.
- Map to 3D or flat to isometric: feed the same ids to both scenes.

## Pitfalls

- Bars that do not start at zero; axes that change scale mid-piece.
- Numbers on screen for under a second.
- A takeaway sentence the chart does not support.
- Pairs well with: cursor-demo (the dashboard it came from), modular-grid, mechanism.
