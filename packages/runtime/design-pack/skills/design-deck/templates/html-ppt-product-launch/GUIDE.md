---
title: Product launch
description: Dark and light slides with one hot accent — a sales or launch deck with momentum.
---

# Product launch — deck template

**Look.** Near-black cover and dark slides alternating with white ones, a warm orange-to-red accent on a hero shape and icon tiles, Inter for everything with very large, tight headlines.

**Best for.** product launches, team rollout proposals, B2B sales pitches.

**Avoid for.** quiet research or editorial decks.

**Slides in the example.** cover with hero object, the cost, the alternative, proof at scale, rollout plan, the ask (8 slides).

## Use it

- Start from `templates/html-ppt-product-launch/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Keep the dark / light rhythm and one accent; the hero object is a placeholder block until the user provides the real product image.
