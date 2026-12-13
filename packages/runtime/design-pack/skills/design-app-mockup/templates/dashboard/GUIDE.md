---
title: Analytics app
description: An admin dashboard screen — sidebar, top bar, KPI cards and a chart.
---

# Analytics app

**Look.** Warm off-white (`#FAFAF9`), white surfaces, ink text, a terracotta accent (`#C96442`), green and red for deltas; system sans; one line chart and one table.

**Best for.** admin and analytics screens of a web app, when the dashboard is a product screen rather than a data report (a data report built from real data belongs in a dashboard project).

**Structure of the example.** fixed sidebar → top bar with search and user → KPI row → main chart → recent activity table.

## Use it

- Start from `templates/dashboard/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Each KPI shows value, change and period; tables right-align numbers; sample values are marked as samples.
