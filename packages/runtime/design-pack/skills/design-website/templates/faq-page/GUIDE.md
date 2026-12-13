---
title: FAQ / help center
description: An FAQ page with search, category filters and accessible accordions.
---

# FAQ / help center

**Look.** Neutral light page with clear section headings, accordion rows with a chevron, and a contact block at the end.

**Best for.** FAQ, help-center and support pages.

**Structure of the example.** header with search → category filter → accordion questions by category → still-have-questions block.

## Use it

- Start from `templates/faq-page/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Accordions are real `<details>` / buttons with `aria-expanded`; search and filters must work; answers only from the user's material.
