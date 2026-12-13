---
title: Release poster
description: A vertical poster with a warm gradient, a big word mark and release details.
---

# Release poster

**Look.** Warm orange-to-gold gradient (`#C96442` to `#E9B94A`) on near-black, white Inter Tight type with a serif italic word, JetBrains Mono details, a rounded app mark.

**Best for.** release and launch posters, share images, event announcements.

**Structure of the example.** mark → release kicker → giant title → sub-line → details strip.

## Use it

- Start from `templates/poster-hero/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Vertical 3:4 or 9:16 canvas; one gradient, one mark; text inside a safe margin.
