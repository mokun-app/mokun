---
title: Light leak opener
description: A cinematic opening card — film light leaks, grain, letterbox and a large serif.
---

# Light leak opener

**Look.** Dark brown-black (`#1A0D08`) with warm amber and orange light leaks (`#FFB547`, `#FF7E3F`), cream type in EB Garamond italics, mono reel labels; 16:9 letterbox bars and grain.

**Best for.** film and story openers, chapter cards, documentary and brand intros.

**Structure of the example.** letterboxed stage → drifting light leaks → title and sub-line → reel labels.

## Use it

- Start from `templates/frame-light-leak-cinema/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Leaks drift slowly and loop seamlessly; type stays still and centered.
