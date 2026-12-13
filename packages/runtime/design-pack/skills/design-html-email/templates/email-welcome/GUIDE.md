---
title: Welcome email
description: A welcome after sign-up — next step button, account details box, trial dates box, support and help links.
---

# Welcome email

**Look.** Light grey page, white card of 570 px, near-black text in Nunito Sans (Helvetica and Arial as fallbacks), one blue button and two grey information boxes.

**Best for.** welcome and onboarding mails after sign-up or a trial start, and account-created confirmations with login details.

**Structure of the example.** preheader → masthead name → welcome heading → the one next step and its button → login details box (page, username) → trial length and a dates box → support and help lines → sign-off with a P.S. → fallback URL as plain text → footer with company address.

## Use it

- Start from `templates/email-welcome/example.html`: keep its structure, spacing and craft. It is a Mustache-style
  template: every `{{token}}` is a data slot. Replace each with the brief's value or a plausible sample; when the user
  sends through a tool that merges fields, keep the tags in that tool's syntax instead.
- Choose one next step for the button (`Create your first project`, `Verify your email`) and write the sentence above
  it to make the step feel small. Never put a password in the mail.
- The two grey boxes are the example's reference blocks: keep the login box, keep the trial box only when there is a
  trial, and delete a box whole when the brief has no such facts. Another fact (plan, workspace URL) is one more
  row in a box: bold label, then value.
- Link tokens (`{{action_url}}`, `{{login_url}}`, `{{help_url}}`, `{{live_chat_url}}`) become labelled placeholders
  (`[Login link]`) the user swaps for real URLs; `{{support_email}}` becomes a placeholder address.
- The masthead `[Product Name]` is a text link: use the brand's name as a wordmark, or a logo image slot with a real `alt`.
- Keep the head `<style>` block (phone sizing, dark mode) next to the inline styles; change a color in both.
- With a project design system, take its colors and fonts for the example's blue and type, written inline.

**Rules.** One next step, not five; dates are written unambiguously; the reader learns who to ask and how.
