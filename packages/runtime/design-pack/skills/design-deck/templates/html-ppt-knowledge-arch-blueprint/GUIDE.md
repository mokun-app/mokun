---
title: Blueprint retro
description: Warm sand ground, a brick-red accent and bordered option cards — a decision deck for engineering.
---

# Blueprint retro — deck template

**Look.** Warm sand background, near-black text, brick red (`#b5402e`-like) for the recommended option and kickers, Inter with heavy headlines and mono labels; cards with 2 px borders, the chosen card filled in red.

**Best for.** incident retros, architecture decisions, technical proposals that end in a decision.

**Avoid for.** emotional brand storytelling.

**Slides in the example.** cover with decision path, ask, user pain with options, why one option wins, design, metrics, approval, sign-off (8 slides).

## Use it

- Start from `templates/html-ppt-knowledge-arch-blueprint/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Exactly one card per row is the recommendation; the decision is on the cover and repeated on the last slide.
