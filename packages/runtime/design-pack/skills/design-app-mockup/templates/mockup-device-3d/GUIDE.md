---
title: Device showcase
description: An iPhone and a MacBook in 3D-style frames with real HTML on their screens.
---

# Device showcase

**Look.** Near-black stage (`#08080C`) with a soft glow, a phone and a laptop drawn in CSS with perspective, glass-lens highlights, an orange accent (`#FF7849`); Inter / Inter Tight with Noto Sans SC.

**Best for.** product showcases, launch heroes, app store and press imagery for a phone and desktop product.

**Structure of the example.** stage header → tilted phone with a live screen → laptop with a live screen → caption row.

## Use it

- Start from `templates/mockup-device-3d/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Screens hold real, legible HTML content, not screenshots; keep the perspective and the light direction consistent between devices.
