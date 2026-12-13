---
title: Data report
description: A data report page — KPI cards with sparklines, Chart.js charts, a table and insights.
---

# Data report

**Look.** Warm paper (`#F0ECE5`) with white cards, ink, a terracotta accent (`#C96442`) and green / red deltas; Inter with JetBrains Mono figures; Chart.js line and bar charts from the pinned CDN script.

**Best for.** weekly and monthly reports, data summaries from CSV / Excel / JSON, analytics write-ups.

**Structure of the example.** header with period and source → KPI cards with sparklines → two main charts → data table → insights → method note.

## Use it

- Start from `templates/data-report/example.html`: keep its structure, spacing and craft; replace every
  word, number and name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its
  `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style
  new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** Parse the user's real data — never invent figures; every chart sits in a container with a fixed height (Chart.js with `maintainAspectRatio: false` grows forever otherwise); units and period on every number.
