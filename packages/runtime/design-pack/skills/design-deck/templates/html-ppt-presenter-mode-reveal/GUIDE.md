---
title: Live demo
description: Dark navy, blue-violet gradient words and keyboard hints — a deck to drive a live product demo.
---

# Live demo — deck template

**Look.** Dark navy ground, white text, a blue-to-violet gradient for the claim, Archivo Black display and Inter text, rows of compact dark cards with small icons and key hints in mono.

**Best for.** live demos, developer-relations talks, product walkthroughs that switch between slides and a running product.

**Avoid for.** print hand-outs and dense data reviews.

**Slides in the example.** cover, agenda, why canned demos fail, what a presenter view needs, pilot and risk controls, the numbers (6 slides).

## Use it

- Start from `templates/html-ppt-presenter-mode-reveal/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Few words per slide — the demo is the content; speaker detail goes in `<aside data-notes>`.
