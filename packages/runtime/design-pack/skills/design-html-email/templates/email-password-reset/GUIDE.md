---
title: Password reset
description: An account security notice — one button, an expiry, the request's device, a fallback link and what to do if it was not you.
---

# Password reset

**Look.** Light grey page, white card of 570 px, near-black text in Nunito Sans (Helvetica and Arial as fallbacks), one green button; short and plain on purpose.

**Best for.** password resets, sign-in or verification links, security alerts, and any message with one time-limited action.

**Structure of the example.** preheader → masthead name → greeting → what was requested and how long the link lives → button → request context (device, browser) and "ignore this if it was not you" → sign-off → fallback URL as plain text → footer with company address.

## Use it

- Start from `templates/email-password-reset/example.html`: keep its structure, spacing and craft. It is a Mustache-style
  template: every `{{token}}` is a data slot. Replace each with the brief's value or a plausible sample; when the user
  sends through a tool that merges fields, keep the tags in that tool's syntax instead.
- To adapt it to another notice (verify an address, confirm a sign-in, a security alert), change the sentence, the
  button label and the expiry — keep the one-action shape and the fallback URL under the button.
- Link tokens (`{{action_url}}`, `{{support_url}}`) become labelled placeholders (`[Reset link]`) the user swaps for
  real URLs; the fallback line shows the same placeholder as plain text.
- The masthead `[Product Name]` is a text link: use the brand's name as a wordmark, or a logo image slot with a real `alt`.
- Keep the head `<style>` block (phone sizing, dark mode) next to the inline styles; change a color in both.
- With a project design system, take its colors and fonts for the example's green and type, written inline.

**Rules.** State the expiry and what to do if the reader did not ask; never ask for a password, code or card in the email; the one button stays above the fold on a phone.
