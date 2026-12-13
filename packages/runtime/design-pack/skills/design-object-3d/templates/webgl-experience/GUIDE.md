---
title: WebGL field
description: A full-screen real-time shader scene with a typographic overlay — no libraries needed.
---

# WebGL field

**Look.** A dark, glowing generative field (aurora-like) rendered with plain WebGL, a large headline and small caption laid over it.

**Best for.** immersive heroes, generative backgrounds, 3D or shader experiments.

**Structure of the example.** a full-window canvas → shader setup → animation loop → overlay text.

## Use it

- Start from `templates/webgl-experience/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Handle resize and device pixel ratio; pause when the tab is hidden; provide a static fallback when WebGL is unavailable; keep the overlay readable over every frame.
