---
title: Receipt
description: A purchase receipt — masthead, payment note, optional coupon, line-item table with total, PDF button.
---

# Receipt

**Look.** Light grey page, white card of 570 px, near-black text in Nunito Sans (Helvetica and Arial as fallbacks), a blue button and a green coupon button; a calm, system-mail voice.

**Best for.** receipts for a purchase or subscription payment, and any transactional mail that confirms money was taken.

**Structure of the example.** preheader → masthead name → greeting → payment note (card on the statement) → optional discount box → receipt id and date → description / amount table with total → support line and sign-off → "Download as PDF" button → printable-copy note → footer with company address.

## Use it

- Start from `templates/email-receipt/example.html`: keep its structure, spacing and craft. It is a Mustache-style
  template: every `{{token}}` is a data slot. Replace each with the brief's value or a plausible sample; when the user
  sends through a tool that merges fields, keep the tags in that tool's syntax instead.
- `{{#each receipt_details}} … {{/each}}` wraps one table row: write three or four rows (description left, amount
  right) and remove the two loop tags. Totals must add up; keep currency and decimals consistent.
- Link tokens (`{{action_url}}`, `{{billing_url}}`, `{{support_url}}`) become labelled placeholders
  (`[Billing link]`) the user swaps for real URLs.
- The masthead `[Product Name]` is a text link: use the brand's name as a wordmark, or a logo image slot with a real `alt`.
- The discount box is optional. A receipt is a record: delete the box when the brief has no offer.
- The footer carries the company name and postal address placeholders; add why the reader receives the mail.
- Keep the head `<style>` block (phone sizing, dark mode) next to the inline styles; change a color in both.
- With a project design system, take its colors and fonts for the example's blue, green and type, written inline.

**Rules.** The total and the payment method are the first things a reader looks for: keep them visible without scrolling on a phone; never invent card numbers, ids or amounts as if they were real — use clearly sample values.
