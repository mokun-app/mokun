---
title: Simple operating review
description: Warm off-white, one terracotta accent and plain sans type — the quiet default deck.
---

# Simple operating review — deck template

**Look.** Off-white (`#fafaf9`) and a dark section color, one terracotta accent (`#c96442`), system sans for text, Georgia for an occasional serif touch. Big numbers, short sentences, nothing decorative.

**Best for.** operating reviews, internal updates, any deck that should simply be clear.

**Avoid for.** launches or brand moments that need personality.

**Slides in the example.** title (dark), statement, big stat, three paths, decision (6 slides).

## Use it

- Start from `templates/simple-deck/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Alternate light and dark slides for rhythm; one number or one sentence carries each slide.
