---
title: Contact widget
description: A floating chat / contact widget — welcome screen, links, meeting button and message field.
---

# Contact widget

**Look.** White panel with soft shadow and a bright blue accent (`#4F7CFF`), slate neutrals, Inter; a launcher bubble, a welcome card, link rows and a message input.

**Best for.** site contact and support widgets, chat launchers, portfolio and small-business contact entry points.

**Structure of the example.** page backdrop → launcher button → open panel: greeting, quick links, meeting button, message input.

## Use it

- Start from `templates/contact-widget/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Links point only to what the user gives (no placeholder third-party services); the panel works with keyboard and has a visible close control; messages do not send anywhere.
