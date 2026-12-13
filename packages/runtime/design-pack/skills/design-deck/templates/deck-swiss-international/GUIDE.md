---
title: Swiss international
description: International Klein Blue, white grotesk type and a strict grid — International Style slides.
---

# Swiss international — deck template

**Look.** International Klein Blue (`#002FA7`) and paper white, Inter Tight in heavy weights, JetBrains Mono meta lines, a 16-column grid and thin rules.

**Best for.** design-forward announcements, studio and conference decks, manifestos.

**Avoid for.** playful or decorative decks.

**Slides in the example.** blue cover and a paper content slide (2 slides — extend with the same grid).

## Use it

- Start from `templates/deck-swiss-international/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** One saturated color with white and black; everything snaps to the grid.
