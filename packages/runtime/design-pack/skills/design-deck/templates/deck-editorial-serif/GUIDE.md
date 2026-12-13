---
title: Editorial serif deck
description: Cream, ink and deep chestnut in an editorial serif — a fundraising narrative.
---

# Editorial serif deck — deck template

**Look.** Cream ground, ink text and a deep chestnut accent, an editorial serif for statements with a sans for labels (theme `holm`).

**Best for.** fundraising and Series A narratives, founder letters, editorial pitches.

**Avoid for.** loud launches.

**Slides in the example.** cover, the problem in one number, the round (3 slides — extend with the same layouts).

## Use it

- Start from `templates/deck-editorial-serif/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The example carries all eight theme token sets of this deck family (`helix`, `holm`, `vance`,
  `bevel`, `world-dark`, `world-mint`, `atlas`, `bluehouse`); `<body data-theme="…">` picks one for
  the whole deck — never switch themes per slide. With a design system the default theme
  takes the system's roles and the other themes are derived from them.

**Keep the character.** Statements are full sentences in the serif; chestnut for the key figure only.
