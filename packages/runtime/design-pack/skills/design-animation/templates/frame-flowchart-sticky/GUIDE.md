---
title: Sticky flowchart
description: A whiteboard flowchart frame — sticky-note nodes joined by curved arrows that draw in.
---

# Sticky flowchart

**Look.** Warm paper (`#F4EDE1`) with a dot grid, yellow, pink, green and blue sticky notes, Caveat and Patrick Hand lettering, ink SVG curve connectors.

**Best for.** process and onboarding explainers, brainstorm recaps, step-by-step clips.

**Structure of the example.** title → numbered sticky notes → curved connectors drawing between them.

## Use it

- Start from `templates/frame-flowchart-sticky/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Steps numbered in reading order; connectors draw after the note they leave from.
