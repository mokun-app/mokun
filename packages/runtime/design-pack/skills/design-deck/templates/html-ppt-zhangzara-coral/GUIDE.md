---
title: Coral campaign
description: Coral, cream and black with a zig-zag motif and Bebas headlines — a growth campaign playbook.
---

# Coral campaign — deck template

**Look.** Coral (`#E85D5D`), cream (`#F5F0E8`) and near-black, a zig-zag pattern band, Bebas Neue display in capitals, Inter text; one growth chart drawn with Chart.js.

**Best for.** growth and marketing campaigns, community programmes, quarterly marketing plans.

**Avoid for.** quiet editorial or academic decks.

**Slides in the example.** cover, market moment, target rings, funnel, referral loop chart, channels, quote, six-week sprint, compounding loops, close (10 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-coral/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The chart slides draw with Chart.js from the pinned CDN script in the example (kept below the
  stage): change the data arrays, keep one chart per slide and label the axes.

**Keep the character.** Coral is the brand field; capitals for headlines only.
