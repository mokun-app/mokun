/**
 * Craft doctrine of the hand-written page families a user revisits: dashboard,
 * planner, tracker. Served on demand by `get_artifact_craft`
 * (`artifact-craft-policy.ts`); each family block is followed by the rules and
 * reference shell they share (`artifact-craft-page-shell.ts`). The page itself is
 * written with `create_artifact` (long pages: `workspace_create` + `workspace_append`).
 */

import { PAGE_SHARED_DOCTRINE } from "./artifact-craft-page-shell.js";

const DASHBOARD_BLOCK = `# Dashboard craft

## Job
Help someone decide or understand from data in under a minute of scanning. The page is an argument with evidence, not a wallpaper of widgets.

## Hierarchy
1. **Thesis** — one sentence the page proves (subtitle / focus copy).
2. **Answer strip** — 3–6 KPIs that are independently meaningful: label, value with unit, comparison (versus previous period, target or baseline, with direction and size of change). Drop vanity metrics.
3. **Evidence** — one primary visual that proves the thesis, then the table behind it.
4. **Detail** — drill-down, caveats, sources, next actions.

## Chart choice per question
| Question shape | Prefer |
| --- | --- |
| How did it change | line (or columns for few periods), time on the x axis, zero baseline for columns |
| Who/what ranks | horizontal bars sorted by value, values printed |
| A vs B | comparison table and/or paired bars with numeric values |
| Part of a whole | one stacked bar or a donut with at most 5 slices, only when parts add up to a meaningful total |
| What is the inventory | dense table with real columns, sortable when long |
| Why / narrative | prose and lists with substantive copy |

## Page discipline
- Tables: right-aligned numbers with units in the header, status as pills with a stated meaning, sticky header when long, row count shown.
- Filters, search and sort actually change the rows, the KPIs and the chart together; show the active filter and an empty result state. Recompute from one filtered array in one render function.
- Density: a dashboard may be compact, but spacing stays on one scale and a KPI never wraps its number.
- Data in a file or a research result: read it first (\`run_analysis\`, the workbook), then write its real rows and figures into the page.
- Omit empty panels instead of filling them.

## Anti-patterns
- KPI chrome + one thin section claiming "comprehensive"
- Duplicate panels saying the same thing
- Decorative bars with no values; pie charts with many slices
- Generic titles ("Overview", "Insights") without domain nouns
- Invented sample data when research or files exist

## Done check
A skeptical reader can state the thesis, point to the proving table or visual, and know what to do next or which option to pick; changing a filter changes every number that depends on it.`;

const PLANNER_BLOCK = `# Planner craft

## Job
Tell the user **what to do, when, where, and what to remember** — a usable plan, not a brochure.

## Hierarchy
1. **Outcome** — what "done" looks like.
2. **Sequence** — ordered steps, or days as time blocks (time, place, duration), on a timeline or as day columns; today or the next step is highlighted.
3. **Per-step detail** — nest places, bookings, maps, tickets, notes under the step that owns them.
4. **Prep and checklists** — only what must happen before or between steps; items have an owner or a timing.
5. **Tips and resources** — short, specific, linked to the step they help.

## Architecture rules
- Prefer 4–6 broad sections (Route, Day trips, Transport, Bookings, Before departure). Never one top-level tab per category.
- Each stop or day card stands alone: title, timing, nested places, food, transport, links.
- Links are real actions (map, booking, ticket, official page) or omitted.
- Checklist ticks and personal notes persist; progress is shown (done of total).
- Printable view: a print stylesheet (\`@media print\`) that drops the nav and controls, expands collapsed days, avoids page breaks inside cards and keeps the plain light palette.

## Anti-patterns
- Category sprawl with orphan cards; empty title-only cards
- Analytics or KPI chrome on a trip or study plan
- Vague checklist items ("do research") without owner or timing
- A timeline that cannot be read at 390px

## Done check
Someone could execute tomorrow using only this page, without asking for the next link or which stop a booking belongs to, and print it.`;

const TRACKER_BLOCK = `# Tracker / workbench craft

## Job
Support **repeated use**: log something, see history, get a useful summary. Persistence is the product.

## Hierarchy
1. **Today / quick log** — the primary input within one glance, one tap to submit, sensible defaults and the last value prefilled.
2. **Status** — a few stats that change the moment the user logs (today's total, streak, progress to a goal), never fake dashboards.
3. **History** — past entries newest first, editable and deletable, grouped by day or week.
4. **Reflection** — trend chart, totals and a note field that help the next session.

## Interaction rules
- Logging updates status, chart and history in the same render and survives a reload.
- Delete asks for undo or confirmation; edit keeps the original date.
- Every tab, section and block the brief names exists on the page — reread the brief against the page before you finish.
- No dead navigation items; goals and units are editable settings.

## Anti-patterns
- Analytics-only shells with no way to add an entry
- Placeholder library rows; controls that look editable but do not persist
- A chart whose data cannot be entered
- Turning a habit or fitness log into a presentation deck

## Done check
Use it twice in your head: after the second log, history, status and chart must look different, and after a reload they still do.`;

export const DASHBOARD_CRAFT_DOCTRINE = `${DASHBOARD_BLOCK}\n\n${PAGE_SHARED_DOCTRINE}`;
export const PLANNER_CRAFT_DOCTRINE = `${PLANNER_BLOCK}\n\n${PAGE_SHARED_DOCTRINE}`;
export const TRACKER_CRAFT_DOCTRINE = `${TRACKER_BLOCK}\n\n${PAGE_SHARED_DOCTRINE}`;
