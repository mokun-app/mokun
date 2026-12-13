---
title: Invoice
description: A printable invoice — sender, recipient, line items, tax and totals, payment details.
---

# Invoice

**Look.** Warm grey page (`#f3f1ec`) with a white sheet, deep green accent, Iowan Old Style / Charter display with system sans and mono for figures.

**Best for.** invoices, quotes and billing statements.

**Structure of the example.** sender and recipient → invoice meta → line items table → tax breakdown → totals → payment instructions.

## Use it

- Start from `templates/invoice/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Figures right-aligned in tabular numerals; totals computed correctly from the lines; the sheet prints on one A4 / Letter page (`@page`); bank details are placeholders unless the user gives them.
