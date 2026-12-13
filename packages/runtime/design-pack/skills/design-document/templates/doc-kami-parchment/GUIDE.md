---
title: Kami document
description: A print-grade document on warm parchment — ink-blue accent and one serif family.
---

# Kami document

**Look.** Parchment (`#F5F4ED`) with near-black ink, ink blue (`#1B365D`), Source Serif for everything with IBM Plex Mono for folios; numbered pillars and hairline rules.

**Best for.** white papers, one-pagers, studio documents, essays that should read like print.

**Structure of the example.** running header → title with italic accent → lead → numbered pillars → body → colophon.

## Use it

- Start from `templates/doc-kami-parchment/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** One serif family and one accent; print at A4 / Letter without clipping.
