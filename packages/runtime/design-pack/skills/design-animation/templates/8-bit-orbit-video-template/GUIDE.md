---
title: 8-bit orbit clip
description: A retro pixel motion clip — starfield, arcade colors and scene transitions in one composition.
fonts:
  - PressStart2P-400.woff
  - Inter-var.woff
---

# 8-bit orbit clip

**Look.** Deep navy (`#07133E`) with a cyan grid and stars, arcade yellow (`#FFE75C`), pink and cyan; Press Start 2P for the pixel type and Inter for text, on a 1920×1080 stage. The pack fonts sit in `assets/fonts/` beside the page.

**Best for.** intros, teasers, game and community clips, retro-styled announcements.

**Structure of the example.** one looping film (8.7 s): title card with a punch-in and a twinkling starfield → roadmap scene (dashed spine, four nodes, dated cards) → resource bars filling. The pager and the dots follow the scene.

## Use it

- Start from `templates/8-bit-orbit-video-template/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Copy `references/vendor/anime.umd.min.js` and `references/vendor/motion-kit.js` to `artifacts/<name>/vendor/` (byte
  copies); the page loads both. The whole film is one paused Anime.js timeline registered with
  `MokunMotion.register(tl, { loop: true })` (`references/animejs.md`).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Scenes are `scene:<id>` labels at `T12` and `T23` (ms). To change a scene, edit its markup and its block of
  tweens; to add one, add a section, a block at a new cut time and a pager entry. Total length is `FILM`.
- Entrances start hidden in CSS (the first frame of a tween is the page's own state), and a property that is
  tweened twice on one element gives the later tween only its end value — keep both when you edit.
- Stars come from `MokunMotion.random(seed)`; the layout never reads the clock, so every frame is a pure function of time.

**Rules.** Keep the pixel grid crisp and the palette to four arcade colors; every scene reads as a still frame too.
