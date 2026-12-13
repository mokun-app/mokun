---
title: Kami paper
description: Warm parchment, ink-blue accent and a reading serif — a print-grade academic or lab deck.
---

# Kami paper — deck template

**Look.** Parchment (`#f5f4ed`) and deep ink-blue (`#1B365D`) sections, Source Serif for headings and reading text, Source Sans for labels, JetBrains Mono for data. One serif weight, no italics, warm greys only.

**Best for.** lab meetings, research talks, studies and evidence reviews, white-paper style decks.

**Avoid for.** high-energy marketing decks.

**Slides in the example.** cover, field overview, gap, design, results, claim, caveats, next experiment, end (9 slides).

## Use it

- Start from `templates/kami-deck/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Warm greys only (no cool greys); figures and tables in mono with generous spacing; claims stated as carefully as the evidence allows.
