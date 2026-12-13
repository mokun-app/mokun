---
title: After hours clip
description: A dark luxury editorial clip — serif title cards and magazine chapter spreads.
fonts:
  - Inter-var.woff
  - CormorantGaramond-500.woff
  - CormorantGaramond-500i.woff
---

# After hours clip

**Look.** Near-black (`#0A090F`) with off-white text, a hot pink accent (`#FF4EA2`), Cormorant Garamond display and Inter text; slow reveals and a five-column wipe between chapters on a 1920×1080 stage. The pack fonts sit in `assets/fonts/` beside the page.

**Best for.** fashion and luxury teasers, cinematic title sequences, premium brand motion.

**Structure of the example.** one looping film (8.4 s): house name → two chapter pages (a numbered spread, a pull quote), each entered through a wipe. The running head and the pager follow the chapter.

## Use it

- Start from `templates/after-hours-editorial-template/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Copy `references/vendor/anime.umd.min.js` and `references/vendor/motion-kit.js` to `artifacts/<name>/vendor/` (byte
  copies); the page loads both. The whole film is one paused Anime.js timeline registered with
  `MokunMotion.register(tl, { loop: true })` (`references/animejs.md`).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Chapters are `scene:<id>` labels at `T12` and `T23` (ms); `cut(at, from, to, reveal)` draws the wipe, swaps the
  scenes and the running head behind it, then calls `reveal(at)` for that chapter's entrances. Add a chapter by adding
  a section, a running-head entry, a pager entry and one more `cut(...)`. Total length is `FILM`.
- Entrances start hidden in CSS (the first frame of a tween is the page's own state), and a property that is
  tweened twice on one element gives the later tween only its end value — keep both when you edit.

**Rules.** Slow, confident timing; one accent; type stays the hero — no busy effects.
