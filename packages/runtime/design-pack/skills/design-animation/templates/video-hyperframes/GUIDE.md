---
title: Frame sequence
description: A continuous multi-frame animation — big kinetic type over a warm gradient, frame by frame.
---

# Frame sequence

**Look.** Dark warm gradient with orange and gold glows (`#C96442`, `#E9B94A`), huge Inter Tight type with serif italic accents and a frame indicator.

**Best for.** kinetic-type explainers, social clips, statement sequences.

**Structure of the example.** a sequence of full-screen frames, each one statement, advancing automatically.

## Use it

- Start from `templates/video-hyperframes/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** One statement per frame; frame timing even unless a beat needs a pause.
