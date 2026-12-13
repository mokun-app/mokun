---
title: Signal
description: Midnight navy and paper slides with a serif statement — a strategy decision memo.
---

# Signal — deck template

**Look.** Midnight navy (`#1C2644`) and paper (`#F0ECE3`) slides, Source Serif headlines with italic gold accents, DM Sans text and IBM Plex Mono labels.

**Best for.** strategy and corporate-development memos, investment decisions, board narratives.

**Avoid for.** playful or consumer decks.

**Slides in the example.** cover, why now, the recommendation, the recurring question, three numbers, quote, three options, the rejected option — then a library of ten reusable layouts (statement, chart, process, breakdown, hierarchy, before / after, cycle) (18 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-signal/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** One recommendation, stated early and repeated at the end; italics only on the decisive word.
