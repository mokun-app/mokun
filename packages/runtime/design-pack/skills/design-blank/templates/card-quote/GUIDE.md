---
title: Quote card
description: A share card for a post — a big serif quote on a dark warm gradient.
---

# Quote card

**Look.** Dark warm gradient (`#15140F` with gold glow), white Noto Serif quote with a gold italic accent word, Inter Tight and JetBrains Mono for author and handle.

**Best for.** quote and data cards to pair with a post, share images.

**Structure of the example.** tag → large quote → author with handle and date.

## Use it

- Start from `templates/card-quote/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** One quote, at most two lines per sentence; the author line is real or a placeholder.
