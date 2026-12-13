---
title: Tech talk
description: Dark slate with gradient headline words — an engineering tech-sharing session.
---

# Tech talk — deck template

**Look.** Dark slate ground with soft light blooms, white text, a blue-violet gradient on the key words, Archivo Black and Inter (Noto Sans SC for CJK text), bordered dark cards for problems and solutions, a speaker chip on the cover.

**Best for.** internal tech talks, engineering all-hands, architecture explainers.

**Avoid for.** customer-facing sales decks.

**Slides in the example.** cover with speaker, roadmap, the problem, map the talk first, pick a real system, a fallback for every live demo, three numbers, make it a habit (8 slides).

## Use it

- Start from `templates/html-ppt-tech-sharing/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Code and numbers in mono; one gradient phrase per slide, the rest plain white on slate.
