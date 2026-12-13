---
title: Logo outro
description: A brand closing frame — segmented logo assembly, glow bloom and tagline reveal.
---

# Logo outro

**Look.** Near-black (`#08090C`) with a violet accent (`#7C5CFF`) glow, white Inter Tight word mark and tagline; the mark assembles from segments, then the tagline types in.

**Best for.** video outros, brand closing frames, product reveal endings.

**Structure of the example.** dark stage → logo segments assemble → glow bloom → word mark and tagline → small links.

## Use it

- Start from `templates/frame-logo-outro/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Use the user's real logo (or a labelled placeholder mark); the final frame holds long enough to read.
