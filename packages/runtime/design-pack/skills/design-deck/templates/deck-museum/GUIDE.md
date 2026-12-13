---
title: Museum deck
description: Black and ivory with a vermilion accent and a big serif — a museum-style story deck.
---

# Museum deck — deck template

**Look.** Black slides with ivory serif display type and a vermilion accent rule; small caps captions and a framed image slot (theme `atlas`).

**Best for.** histories, cultural and narrative pitches, long-form story decks.

**Avoid for.** dense metric reviews.

**Slides in the example.** cover, the scene, the turning point (3 slides — extend with the same layouts).

## Use it

- Start from `templates/deck-museum/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The example carries all eight theme token sets of this deck family (`helix`, `holm`, `vance`,
  `bevel`, `world-dark`, `world-mint`, `atlas`, `bluehouse`); `<body data-theme="…">` picks one for
  the whole deck — never switch themes per slide. With a design system the default theme
  takes the system's roles and the other themes are derived from them.

**Keep the character.** One serif voice, vermilion only for the rule and one word; image slots stay labelled until real images arrive.
