---
title: Long table
description: Warm paper, one brick-red ink and a giant italic figure — a finance model presentation.
---

# Long table — deck template

**Look.** Warm paper (`#FAF1E2`) printed in a single brick red (`#B53D2A`); Fraunces italic for big figures, Bricolage Grotesque headlines; bordered cards and small pills, all in the one ink.

**Best for.** unit economics, financial models, pricing and FP&A reviews.

**Avoid for.** multi-color brand decks.

**Slides in the example.** cover, the answer first, three cost drivers, the metric, the path, scale scenario, four-quarter forecast, the recommendation (8 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-long-table/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** One ink only; the big italic figure is the hero of each data slide.
