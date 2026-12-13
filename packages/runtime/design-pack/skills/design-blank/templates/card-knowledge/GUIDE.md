---
title: Knowledge cards
description: A swipeable series of tall knowledge cards — tips, numbers and a soft gradient.
---

# Knowledge cards

**Look.** Peach-to-cream gradient cards (`#F3EEE5`, `#E9B94A` accents) with dark brown text, Noto Sans SC / Inter, rounded corners, a page counter and tag pills.

**Best for.** tip lists, how-to carousels, knowledge posts for social platforms.

**Structure of the example.** a cover card with the hook → one card per tip with number, title and short text → a closing card.

## Use it

- Start from `templates/card-knowledge/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** 3:4 cards; one idea per card; the counter matches the series.
