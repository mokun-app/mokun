---
title: Liquid hero
description: A fluid gradient background with a quote overlay — aurora violet and pink blobs.
---

# Liquid hero

**Look.** Deep indigo (`#1E1B4B`) with drifting violet (`#7C5CFF`), lilac and pink blobs blurred into a liquid field, white Inter Tight headline with a serif italic accent.

**Best for.** video intros, landing heroes, quote cards, posters with motion.

**Structure of the example.** full-bleed liquid field → headline quote → sub-line → small call to action.

## Use it

- Start from `templates/frame-liquid-bg-hero/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Blobs move slowly on transform only; text keeps contrast over every frame of the field.
