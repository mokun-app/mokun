---
title: Metrics stand-up
description: Dark violet-black, one big number and a yellow highlight — a weekly metrics update.
---

# Metrics stand-up — deck template

**Look.** Near-black violet (`#0E0D12`) with warm paper text, a yellow (`#FFCC4D`) and violet (`#B388FF`) accent, a heavy sans for one big headline number, compact proof lines below.

**Best for.** weekly and monthly metric updates, KPI stand-ups, ops reviews.

**Avoid for.** narrative brand decks.

**Slides in the example.** cover with one number, the context, the proof line by line, why it slipped, the exception, the risk, the decision and owner, the call (8 slides).

## Use it

- Start from `templates/weekly-update/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** One number per slide leads; every line of proof shows value, change and period.
