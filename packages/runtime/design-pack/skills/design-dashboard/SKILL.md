---
name: design-dashboard
description: Design project skill for dashboards — a hand-written HTML data dashboard in the project's design system.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Dashboard

The output is **one responsive HTML page**, shown live beside the chat. You write it by hand, in
the design system of this chat when it has one (colors, chart series, fonts, radii, both themes)
as `references/page-tokens.md` says, and in the role defaults it names otherwise.

## Files in this skill (read with `read_skill_file`)

- `references/craft/color.md`, `references/craft/accessibility-baseline.md`.
- `references/page-tokens.md` — how a page uses the project's design system, or the role defaults a page writes without one.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/tweaks.md` — the 2–6 controls (density, accent, layout variant…) the page declares for the user to turn.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

## Before you build

When the brief leaves open who the dashboard is for, its tone or its structure, ask those
decisions once with `request_user_input` — a `questions` list of up to three `choice` steps with
2–4 options each — before writing anything. A brief that already answers them goes straight to
building; never ask in prose and never ask twice.

## Build

1. The doctrine (density, hierarchy, chart and table craft) comes from `get_artifact_craft` with
   family `dashboard`; call it once unless it is already in this conversation. The recipes below
   only choose the structure.
2. Data: use the user's data — from the brief, attached files or the conversation. Read a file
   before you chart it, and carry every figure over unchanged. When the brief has no data (a
   design mockup), use plausible sample values and mark them: the page says "Sample data" (in
   the user's language) near the title and your reply says so. Never present sample values as
   real figures.
3. Write to `artifacts/<short-name>/<short-name>.html`: structure and styles with
   `workspace_create`, further sections with `workspace_append` (or one `artifact action=create` call
   when the page is short). Charts are inline SVG drawn from the data or a pinned chart library;
   tables are real `<table>`s with header cells.
4. Lead with the few numbers that answer the user's question; group the rest by the question it
   answers, not by data source. Colors come from the design system's tokens; use a status color
   only where the data means something (good / bad, a highlighted series), and never as the only
   cue.
5. The layout works at 390 px and at 1280 px without horizontal scrolling; copy and number
   formats follow the user's language.

## Page recipes

Pick by the question the reader brings, not by the data source. Every recipe starts with the
thesis as a one-sentence subtitle (what the page proves), then 3–6 headline numbers, then the
evidence, then detail. The names below are invented; use the user's own.

**KPI overview — "How is the business / product doing?"**

- Headline numbers: the 4–6 a weekly review opens with (revenue, active users, conversion,
  churn), each with its change and a small sparkline.
- Evidence: a line chart over time (or bars for a breakdown), wide, beside a ranked bar list of
  the top segments.
- Detail: a table of the drivers, then the recommendation in prose. Add filter chips (region,
  plan) only when every record carries that field.

**Operations monitoring — "Is everything running, and what needs me now?"**

- Headline numbers: the current value of the few health signals (error rate, queue depth,
  uptime) with the change.
- Evidence: a table of services with a status column, **at-risk rows first** (down, then
  degraded, then healthy), owner and last-change columns; the key signal over the last day
  beside it.
- Detail: a timeline of recent incidents and a list of open actions; say when the data was read.

**Finance / budget — "Are we on plan, and where is the gap?"**

- Headline numbers: actual, plan and variance for the period, formatted per the user's locale
  and currency; overruns keep their sign.
- Evidence: actual against plan per category (paired bars), or one chart with a series each.
- Detail: a table per cost center with Plan, Actual, Variance and Status, largest overrun first;
  the explanation and the decision asked in prose.

**Project status — "Will it ship on time, and what blocks it?"**

- Headline numbers: percent complete, milestones done of total, open risks, days to the next
  milestone.
- Evidence: a timeline of milestones in date order with their status, wide, beside the days-left
  figure as the page's focal number.
- Detail: a table of risks (Risk, Impact, Owner, Status), the decisions needed, and the forecast
  in prose.

Mixed questions take the evidence of one recipe and the detail of another; never stack all four.
A section nobody would miss is left out. Table-heavy pages stay dense and scannable (aligned
numbers, tabular figures, sticky header on long tables); a row with a state shows it as text
plus color.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant
tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new
folder for a variant.

## Edit

A comment or a picked element names one picked element: change it with `artifact action=patch` or
`workspace_replace`; never rewrite the whole page for a one-figure change.

## Check before you finish

Run `references/verification.md` and `references/critique.md` with dashboard weighting
(information hierarchy and data fidelity first). Reply briefly: what the dashboard answers,
which data it uses, what is missing, and 2–3 concrete next steps.
