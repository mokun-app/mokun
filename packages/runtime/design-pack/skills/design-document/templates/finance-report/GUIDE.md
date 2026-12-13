---
title: Financial report
description: A quarterly report page — KPI masthead, revenue and cost charts, P&L summary and outlook.
---

# Financial report

**Look.** Light paper (`#f7f6f2`) with white panels, ink near-black, a petrol-blue accent, green and red only for positive and negative values; tabular figures.

**Best for.** quarterly or monthly financial and business reports.

**Structure of the example.** masthead with KPIs → revenue and costs charts → P&L table → top accounts → outlook.

## Use it

- Start from `templates/finance-report/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Every number comes from the user's data; charts are simple inline SVG or HTML with labelled axes; negative values red, positive green, nothing else colored.
