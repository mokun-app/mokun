---
title: Modern resume
description: A minimal single-page resume — one blue accent, clear sections, print-ready A4.
---

# Modern resume

**Look.** Warm grey backdrop with a white A4 sheet, ink text, one blue accent (`#1F4D8F`) for section labels and bullets; Inter (Noto Sans SC for CJK); a main column and a narrow side column.

**Best for.** resumes and CVs for most roles, especially product, engineering and design.

**Structure of the example.** name and title → contact line → summary → experience (role, company, dates, bullets) → projects → side column: skills, education, languages.

## Use it

- Start from `templates/resume-modern/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** One page at A4 (`@page` size A4, no clipping); every bullet starts with an action and a result; contact details are the user's or placeholders.
