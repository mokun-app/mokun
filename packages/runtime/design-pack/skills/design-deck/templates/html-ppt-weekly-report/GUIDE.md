---
title: Weekly review
description: Clean white, blue highlights and line-item lists — a weekly growth or metrics review.
---

# Weekly review — deck template

**Look.** White ground, near-black text, a bright blue accent with a yellow-green highlight on the headline number, Archivo Black and Inter, compact metric lists with small colored tags and right-aligned values.

**Best for.** weekly business and growth reviews, metric stand-ups, analytics updates.

**Avoid for.** narrative brand decks.

**Slides in the example.** cover with the headline metric, what moved, where growth came from, the forecast, what could break it, next steps, the one-line takeaway (7 slides).

## Use it

- Start from `templates/html-ppt-weekly-report/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Numbers right-aligned in tabular figures; every metric shows its period and its change.
