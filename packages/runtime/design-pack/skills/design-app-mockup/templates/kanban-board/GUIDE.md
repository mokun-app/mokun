---
title: Kanban board
description: A sprint board with columns, cards, assignees and a filter bar.
---

# Kanban board

**Look.** Cool light grey (`#F7F7F9`) with white cards, ink text, a violet accent (`#5B3DF0`) and colored labels; system sans; avatars as initials.

**Best for.** task and sprint boards, project management and workflow tools.

**Structure of the example.** header with sprint info and filters → four columns (to do, in progress, in review, done) → cards with label, title, assignee and estimate → side summary.

## Use it

- Start from `templates/kanban-board/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Column counts match their cards; every card has one label color from a small set; drag affordances are visual only unless the brief asks for interaction.
