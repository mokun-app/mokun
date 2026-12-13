---
title: Sprite explainer
description: A pixel-art animated explainer frame — cream stage, a big year and a sprite mascot.
---

# Sprite explainer

**Look.** Cream paper (`#F5EFE2`) with ink, a red accent (`#D92B1C`), DM Serif Display for the big year, Press Start 2P pixel labels, Noto Serif JP display type; a CSS pixel-art sprite and a ticking timeline ribbon.

**Best for.** animated explainer slides, history and culture snippets, playful educational motion.

**Structure of the example.** one stage: chapter label → big display year → animated sprite → kinetic display type → timeline ribbon.

## Use it

- Start from `templates/sprite-animation/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- It plays as a clip: declare the loop length as `data-duration` (seconds) on `<body>`, drive
  motion from time (CSS animations, the timeline, `requestAnimationFrame` timestamps — never frame
  counts or unseeded `Math.random()`), and start on load — the video export records exactly that.

**Rules.** Pixel art snaps to whole pixels (`image-rendering: pixelated` for bitmaps); the loop is seamless.
