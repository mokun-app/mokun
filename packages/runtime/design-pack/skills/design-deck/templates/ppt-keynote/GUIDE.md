---
title: Keynote cards
description: Warm gradient covers and clean white cards — Keynote-style product slides.
---

# Keynote cards — deck template

**Look.** Warm orange-to-amber gradient covers, white and near-black content cards with large rounded corners, Inter Tight headlines with a serif italic accent word, JetBrains Mono labels.

**Best for.** product introductions, launch keynotes, feature walkthroughs.

**Avoid for.** dense analytical decks.

**Slides in the example.** cover, the problem, the idea, three features, traction, proof, thanks (7 slides).

## Use it

- Start from `templates/ppt-keynote/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** One idea per card; the gradient is for covers and section breaks only.
