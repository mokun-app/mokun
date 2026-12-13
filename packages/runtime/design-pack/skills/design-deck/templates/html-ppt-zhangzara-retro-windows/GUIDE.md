---
title: Retro windows
description: Grey desktop and Windows-95 dialogs with pixel type — a security awareness training.
---

# Retro windows — deck template

**Look.** Classic grey desktop (`#C0C0C0`), navy title bars (`#000080`), bevelled buttons and dialogs, Press Start 2P and VT323 pixel fonts; charts drawn with Chart.js inside dialog windows.

**Best for.** security awareness and IT trainings, retro-themed internal talks.

**Avoid for.** brand or luxury decks.

**Slides in the example.** security dialog cover, agenda, readme, data view, features, graphs, metrics log, explorer, timeline, shutdown (10 slides).

## Use it

- Start from `templates/html-ppt-zhangzara-retro-windows/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.
- The chart slides draw with Chart.js from the pinned CDN script in the example (kept below the
  stage): change the data arrays, keep one chart per slide and label the axes.

**Keep the character.** Everything is a window: title bar, bevel and pixel type; charts stay inside dialogs.
