---
title: Consumer deck
description: Deep navy with peach-to-coral gradient cards — a bright consumer pitch.
---

# Consumer deck — deck template

**Look.** Deep navy ground, white heavy sans headlines with a rounded highlight pill, peach and coral gradient metric cards (theme `bluehouse`).

**Best for.** consumer, real-estate and marketplace pitches, growth stories with a few strong numbers.

**Avoid for.** academic or governance decks.

**Slides in the example.** cover with metric cards, the portfolio, the ask (3 slides — extend with the same layouts).

## Use it

- Start from `templates/deck-consumer/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The example carries all eight theme token sets of this deck family (`helix`, `holm`, `vance`,
  `bevel`, `world-dark`, `world-mint`, `atlas`, `bluehouse`); `<body data-theme="…">` picks one for
  the whole deck — never switch themes per slide. With a design system the default theme
  takes the system's roles and the other themes are derived from them.

**Keep the character.** Gradient cards carry numbers only; every number has a label and a period.
