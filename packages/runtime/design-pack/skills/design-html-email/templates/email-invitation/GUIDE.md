---
title: Invitation
description: A team or workspace invitation — who invited you, one set-up button, a reply-to-the-inviter line, help links.
---

# Invitation

**Look.** Light grey page, white card of 570 px, near-black text in Nunito Sans (Helvetica and Arial as fallbacks), one blue button; friendly and direct.

**Best for.** inviting someone to a workspace, team, project or event, and onboarding mails that start with a person rather than a product.

**Structure of the example.** preheader → masthead name → greeting → who invited you and to what → button → who to ask (inviter, support, chat) → sign-off and a P.S. with a help link → fallback URL as plain text → footer with company address.

## Use it

- Start from `templates/email-invitation/example.html`: keep its structure, spacing and craft. It is a Mustache-style
  template: every `{{token}}` is a data slot. Replace each with the brief's value or a plausible sample; when the user
  sends through a tool that merges fields, keep the tags in that tool's syntax instead.
- Lead with the inviter's name and organization and say what the invitee can do after accepting; the button label is the
  action (`Set up account`, `Join the workspace`, `Accept invitation`).
- Link tokens (`{{action_url}}`, `{{help_url}}`, `{{live_chat_url}}`) become labelled placeholders (`[Invitation link]`)
  the user swaps for real URLs. Drop the live-chat sentence when the product has none.
- The masthead `[Product Name]` is a text link: use the brand's name as a wordmark, or a logo image slot with a real `alt`.
- For an event invitation, replace the account sentence with date, time and place and make the button the reply
  action; keep the fallback URL.
- Keep the head `<style>` block (phone sizing, dark mode) next to the inline styles; change a color in both.
- With a project design system, take its colors and fonts for the example's blue and type, written inline.

**Rules.** The first line says who invites and to what; one button; the reader can reach a person, not only a help page.
