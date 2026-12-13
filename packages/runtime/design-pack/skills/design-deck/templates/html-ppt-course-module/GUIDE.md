---
title: Course module
description: Warm white, a serif headline and teal and orange accents — a training or workshop deck.
---

# Course module — deck template

**Look.** Warm white ground, Playfair Display headlines with an italic accent word, Inter text, a teal accent for structure and an orange accent for kickers and rules of thumb; a side outline of learning objectives on content slides.

**Best for.** training modules, onboarding, workshops, internal courses.

**Avoid for.** pitches and data-heavy reviews.

**Slides in the example.** cover, objectives, concept with two cards, demo steps, exercise, self-check, next step (7 slides).

## Use it

- Start from `templates/html-ppt-course-module/example.html`. It already runs on the Mokun deck stage: keep the
  two `data-deck-stage` blocks and the `data-deck` / `data-slide` markup as they are and replace
  the content slide by slide.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Reuse the example's slide layouts; add a new layout only when the content needs one, built from
  the same tokens and spacing.

**Keep the character.** Keep the objectives sidebar in sync with the slide order; exercises are clearly marked as actions for the learner.
