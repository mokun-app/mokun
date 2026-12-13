---
title: Monochrome ledger
description: Ivory paper, near-black ink and hairline rules — a typeset research brief, dense and calm.
---

# Monochrome ledger — deck template

**Look.** Pale ivory ground (`#fafadf`), one near-black ink for text, rules and accents, greys for secondary text. A light geometric sans (Jost) for display, a serif (Lora) for reading text, mono for labels. A thin sidebar label and a running header and footer rule on every slide.

**Best for.** research syntheses, grant and policy briefs, white papers, advisory reports — content that should read like a hand-set ledger.

**Avoid for.** decks that need color-led storytelling or a playful voice; the all-ink palette is deliberately austere.

**Slides in the example.** cover, statement, split text + figure, stats, list, comparison, chart, diagram, timeline, budget table, closer (16 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-monochrome/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** No second color: emphasis comes from size, weight and rules. Keep the running header and footer and the generous left margin.
