---
title: Newsroom chart
description: An editorial chart frame — newsroom serif, a staggered line reveal and annotations.
---

# Newsroom chart

**Look.** Off-white (`#F7F5EE`) with ink and one newsroom red (`#A91D1D`), Source Serif headline, IBM Plex Sans and Mono; an SVG line chart that draws in with labelled inflection points.

**Best for.** data-journalism clips, chart reveals for videos and posts, explainer frames.

**Structure of the example.** kicker and headline → annotated line chart drawing in → source line.

## Use it

- Start from `templates/frame-data-chart-nyt/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Axes, units and source always visible; the reveal follows the data from left to right.
