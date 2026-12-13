---
title: Experiment readout
description: A decision-first readout of one experiment — headline metric, metric table, funnel bars, guardrails and next steps.
---

# Experiment readout

**Look.** Pale green-grey page (`#f3f7f4`) with white bordered cards, near-black ink in Inter (system sans as fallback), green and blue for movement, amber for warnings, small uppercase labels, a very large headline and headline number.

**Best for.** a quantitative result a team has to act on: an A/B test, a pilot, a before-and-after measurement; the reader should leave with a decision.

**Structure of the example.** status pills (kind, dates, owner, confidence caveat) → decision headline with the primary metric in a tinted card → three context cards (hypothesis, audience, guardrails) → metric table (control, variant, read) beside funnel bars → three next-step cards with a tag each.

## Use it

- Start from `templates/research-experiment-readout/example.html`: keep its structure, spacing and craft; replace every word, number and name with the brief's content (labelled placeholders where content is missing). Never invent results: a missing number is `[Metric — value]`.
- State what the data can and cannot support in the top-right pill ("Directional, no p-value yet" in the example); when there is no significance read, say so there.
- The metric table takes one row per metric; the bars show shares that must match the table. Add or remove bars and cards in the same markup; keep the guardrail metrics even when they are flat.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The example's styles are its own CSS plus the Tailwind utilities it uses, inlined in its `<style data-tailwind-port>` block. Utility classes the block does not contain do nothing: style new elements with plain CSS rules (tokens first), not with new utility classes.

**Rules.** The decision comes first and is one sentence; every figure names its source and period; sample figures are labelled as samples until the user supplies real ones.
