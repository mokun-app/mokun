---
title: Mat
description: Deep green and cream with a bold sans and stat cards — a consulting-style final deck.
---

# Mat — deck template

**Look.** Deep green (`#232E26`) and cream (`#EDE6D0`) slides, Bricolage Grotesque headlines, DM Sans text, DM Mono labels; a cream note card on dark slides and big stat blocks.

**Best for.** consulting final presentations, margin and cost programmes, operational turnarounds.

**Avoid for.** playful or consumer decks.

**Slides in the example.** cover, where the margin sits, three drivers, the math, quote, five ranked moves, first step, workstreams, approval (9 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-mat/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Answer first: each slide's headline states the finding, the rest proves it.
