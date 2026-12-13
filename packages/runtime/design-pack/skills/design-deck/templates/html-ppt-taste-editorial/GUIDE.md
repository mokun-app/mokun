---
title: Editorial minimal
description: Cream paper, Instrument Serif display and hairline rules — a quiet, literary memo deck.
---

# Editorial minimal — deck template

**Look.** Paper white (`#FBFBFA`) with ink (`#1A1A19`), Instrument Serif for display with italic accents, Inter Tight for text, JetBrains Mono for meta labels; 1 px hairlines; a muted green and a muted red only as small tags.

**Best for.** investment memos, manifestos, strategy narratives, editorial reports.

**Avoid for.** busy dashboards or loud product launches.

**Slides in the example.** cover, thesis, six theses list, numbers, is / isn't, customers, growth chart, closing, the ask (10 slides).

## Use it

- Start from `templates/html-ppt-taste-editorial/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Macro whitespace and hairlines do the work: no shadows, no gradients, no cards with fills; numbers set in the serif.
