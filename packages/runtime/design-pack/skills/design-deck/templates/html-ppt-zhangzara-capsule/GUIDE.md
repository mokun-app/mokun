---
title: Capsule
description: Off-white with floating pill capsules and a Bodoni headline — a personal review deck.
---

# Capsule — deck template

**Look.** Off-white (`#F5F5F0`) with ink, floating capsule tags in coral, lime, lavender, sky and yellow; Bodoni Moda display with Space Grotesk text; rounded white cards with colored number badges.

**Best for.** self-reviews, promotion packets, personal retrospectives, portfolio summaries.

**Avoid for.** technical or governance decks.

**Slides in the example.** cover, the headline result, three moments, what shipped, judgment calls, the year by quarter, impact in numbers, a framework, what's next, the ask (10 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-capsule/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Capsules are decoration and labels, never body text; one serif headline per slide.
