---
title: Phone screen
description: One app screen in a realistic phone frame — the quickest way to show a mobile idea.
---

# Phone screen

**Look.** Warm off-white app surface, near-black text, one terracotta accent; system fonts so it reads like a native app; the phone frame drawn in CSS with status bar and home indicator.

**Best for.** a single key screen of an iOS or Android app: a home, a detail, a focus or a settings screen.

**Structure of the example.** phone frame → status bar → app header → one primary content block → primary action → tab bar.

## Use it

- Start from `templates/mobile-app/assets/template.html` (the seed) or `templates/mobile-app/example.html` (a finished example): keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** One screen per file; real content and states (selected tab, a filled list, an empty or loading state where it matters); tap targets at least 44 px. For more than one screen use the onboarding or login templates, or `references/device-frames.html`.
