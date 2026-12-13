---
title: Particle field
description: A canvas particle simulation whose compute runs in a Web Worker.
---

# Particle field

**Look.** Near-black (`#0A0B10`) with phosphor green particles (`#63FE13`) and pale labels; a full-bleed canvas with a small headline and counters.

**Best for.** data and simulation visuals, generative backgrounds, technical heroes.

**Structure of the example.** full-bleed canvas → headline → live counters (particles, transport, fps).

## Use it

- Start from `templates/worker-visualizer/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.

**Rules.** Seed the simulation (a fixed seed, not `Math.random()` alone) so every run and every export look the same; the worker is created from an inline blob, no extra files.
