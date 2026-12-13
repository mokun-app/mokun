---
title: Login screens
description: A clean mobile sign-in screen — the base for login, sign-up, reset and two-factor flows.
---

# Login screens

**Look.** Light grey surface (`#F7F8FA`), white cards, an indigo brand color (`#4F46E5`), red and green for error and success; system sans.

**Best for.** sign-in, sign-up, password reset and two-factor screens of a mobile app.

**Structure of the example.** one phone-sized sign-in screen: app mark, welcome line, phone and password fields, primary button, social sign-in, sign-up link.

## Use it

- Start from `templates/login-flow/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Every field has a visible label and error text; when the brief is a flow, add the error, verification and success states as further frames, not just the happy path; social sign-in buttons only for providers the brief names.
