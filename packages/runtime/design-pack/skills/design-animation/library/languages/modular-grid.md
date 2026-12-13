# Modular grid

Says: precise, engineered, rational, scales. Order is the message. · Best for: developer platforms, infra, fintech, design systems, specifications, landing-hero loops.

A strict grid of modules (squares, circles, bars, tiles, Truchet patterns, numbered cells) that rearranges, flips, fills and counts in exact rhythm. Avoid it when warmth or a human story carries the message.

## Look

- An 8- or 12-column grid, visible or implied; everything snaps to it.
- Black on off-white or white on near-black; two or three flat colours; one accent travels through the grid like a signal.
- Monospace labels, indices (`01 - DEPLOY`), coordinates, tabular numbers (`font-variant-numeric: tabular-nums`); hairline rules; Inter-like sans or a mono.
- Modules flip, rotate in 90-degree steps, fill, invert and stagger across the grid in waves.

## Motion

- Locked frame, or exact 2x zoom steps. Events on eighth notes of a 115-130 BPM grid (`references/motion-rhythm.md`).
- Decisive easing: `inOutQuint`, `outExpo`, even linear for conveyor motion. No bounce.
- Patterns propagate: a wave from a corner, a cell that "infects" its neighbours.

## Build

- CSS grid, or absolute positions from a computed layout (cols x rows from the data, never a hard-coded count).
- Stagger by distance from an origin: for each cell, `delay = hypot(col - c0, row - r0) * step`, or use `stagger(30, { grid: [cols, rows], from: "center" })` (`from` also takes an index; the value is milliseconds).
- All patterns from a seeded generator (a small mulberry32-style function), so every run is identical; no `Math.random()`.
- Flips as `rotateX`/`rotateY` of single cells with `backface-visibility: hidden`; counters as tabular numerals updated from a proxy beat.

## Pitfalls

- Off-grid placement, mixed corner radii, decorative gradients, wobbly easing.
- A grid so dense that cells are unreadable at 1x.
- Everything moving at once; let one signal lead and the rest respond.
- Pairs well with: `library/languages/data-story.md`, `library/languages/system-diagram.md`, `library/languages/kinetic-type.md` for labels.
