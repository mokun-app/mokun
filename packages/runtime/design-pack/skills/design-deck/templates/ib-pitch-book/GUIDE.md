---
title: Pitch book
description: Ivory pages, a red serif and dense banker tables — an investment-banking pitch book.
---

# Pitch book — deck template

**Look.** Ivory page frames on a dark band, black and deep red serif headlines (brackets and italics), small caps labels, dense tables, comps and charts in a print-like layout.

**Best for.** pitch books, strategic-alternatives reviews, investor and M&A materials.

**Avoid for.** casual or playful decks.

**Slides in the example.** cover, executive summary, market, valuation context, comparables, valuation summary, DCF, strategic alternatives, use of proceeds, disclaimers (10 slides).

## Use it

- Start from `templates/ib-pitch-book/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Every figure is sourced or marked as an assumption; tables keep tabular figures and right alignment.
