---
title: Cursor reveal
description: A word-by-word quote reveal led by a glowing cursor trail and light rays.
---

# Cursor reveal

**Look.** Black (`#06070A`) with white Inter Tight type, a pink (`#FF3B6F`) and cyan (`#00D4FF`) cursor glow with rays and flares, JetBrains Mono attribution.

**Best for.** quote intros, opening lines, kinetic typography clips.

**Structure of the example.** stage → quote revealed word by word behind a glowing cursor → attribution.

## Use it

- Start from `templates/vfx-text-cursor/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** The reveal pace follows reading speed; the full quote holds at the end.
