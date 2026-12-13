---
title: Grove
description: Forest green, a light serif and italic accents — a calm policy brief.
---

# Grove — deck template

**Look.** Forest green (`#192B1B`) and paper (`#E8E4D6`) slides, Playfair Display headlines with italic color accents, Jost text and JetBrains Mono labels; large faded section numerals.

**Best for.** policy briefs, sustainability and public-sector proposals, research summaries.

**Avoid for.** loud product launches.

**Slides in the example.** cover, the problem, the heat finding, the income gap, three numbers, the package, quote, why grants fail, the ask, the shift, funding by source, effective date (12 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-grove/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Slow and spacious: one serif statement per slide, italics in the accent color only for the key term.
