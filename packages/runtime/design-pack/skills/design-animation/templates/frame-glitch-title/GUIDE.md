---
title: Glitch title
description: A glitch title card — chromatic offset, scanlines and data-corruption bursts.
---

# Glitch title

**Look.** Near-black (`#0D0E10`) with white type split into magenta (`#FF2BD6`) and cyan (`#00F0FF`) offsets, Space Grotesk display and JetBrains Mono status lines.

**Best for.** transitions, cyberpunk heroes, tech teasers, error-themed title cards.

**Structure of the example.** status header → glitching title → sub-line → corner telemetry.

## Use it

- Start from `templates/frame-glitch-title/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Glitches in short bursts with calm between them; the title is readable in most frames; respect reduced motion.
