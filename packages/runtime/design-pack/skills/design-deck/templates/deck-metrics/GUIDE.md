---
title: Minimal metrics deck
description: Light grey, ink and electric blue — a calm investor update.
---

# Minimal metrics deck — deck template

**Look.** Light grey ground, near-black ink, an electric blue accent, a clean grotesk and thin rules; metric tables and a single chart (theme `helix`).

**Best for.** investor updates, board metrics, SaaS growth narratives.

**Avoid for.** playful consumer decks.

**Slides in the example.** cover, operating metrics, the growth driver, the ask (4 slides — extend with the same layouts).

## Use it

- Start from `templates/deck-metrics/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The example carries all eight theme token sets of this deck family (`helix`, `holm`, `vance`,
  `bevel`, `world-dark`, `world-mint`, `atlas`, `bluehouse`); `<body data-theme="…">` picks one for
  the whole deck — never switch themes per slide. With a design system the default theme
  takes the system's roles and the other themes are derived from them.

**Keep the character.** Numbers in tabular figures; blue marks the one figure that matters per slide.
