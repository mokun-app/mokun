---
title: Telemetry terminal
description: Charcoal CRT ground, white phosphor mono and hazard red — dense, tactical and loud.
---

# Telemetry terminal — deck template

**Look.** Near-black (`#0B0B0B`) with phosphor white text, hazard red (`#E61919`) for alarms and emphasis, Archivo Black display set in capitals, JetBrains Mono for everything else, a subtle scanline overlay and ASCII-style rules and status bars.

**Best for.** incident reports, security and operations reviews, technical post-mortems that should feel urgent.

**Avoid for.** warm, consumer-facing or calm editorial decks.

**Slides in the example.** cover with giant numeral, summary, five commitments, numbers, risks, timeline, before / after, audit log, closer (11 slides).

## Use it

- Start from `templates/html-ppt-taste-brutalist/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Density over decoration: aligned mono columns, status codes and timestamps; red only where something is wrong or decided.
