---
title: Cartesian
description: Warm grey paper, Playfair serif and quiet charts — an academic thesis defense.
---

# Cartesian — deck template

**Look.** Warm grey paper (`#EDE8E0`), near-black text, a taupe accent (`#8A8178`) and thin rules; Playfair Display for titles and italic statements, Inter text; bar and line charts drawn with Chart.js in the same muted palette.

**Best for.** thesis defenses, research presentations, economic and policy analyses.

**Avoid for.** bold marketing decks.

**Slides in the example.** title, roadmap, the finding, why naive panels mislead, method, contribution, result chart, pipeline, robustness checks, conclusion (10 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-cartesian/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The chart slides draw with Chart.js from the pinned CDN script in the example (kept below the
  stage): change the data arrays, keep one chart per slide and label the axes.

**Keep the character.** Muted and exact: charts in the paper palette with labelled axes and a stated source.
