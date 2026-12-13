---
title: Magazine article
description: A long-form magazine essay — serif headline, pull quotes and a quiet reading column.
---

# Magazine article

**Look.** Warm paper (`#FAFAF7`) with ink, a terracotta-to-gold gradient accent, Noto Serif / serif headlines, Inter text; a source card, author line and numbered sub-sections.

**Best for.** turning notes or Markdown into a polished long-form article, essays, blog features.

**Structure of the example.** source card → headline → author and date → lead → numbered sections with pull quotes → closing note.

## Use it

- Start from `templates/article-magazine/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Reading column 60–75 characters; quotes and sources are real or marked; one accent.
