---
name: design-document
description: Design project skill for designed documents — a long-form report, guide or white paper as one HTML page that reads well on screen and prints cleanly to PDF.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Document

The output is a **designed long-form document as one HTML file** — a report, guide, proposal, white paper or brochure — that reads well in the preview and prints cleanly when the user exports it as PDF. The project's design system, when it has one, is used
in full as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography-hierarchy-editorial.md` — long-form type: measure, rhythm, headings, pull quotes. Read it before the first draft.
- `references/craft/typography.md`, `references/craft/color.md`, `references/craft/accessibility-baseline.md`, `references/craft/rtl-and-bidi.md`.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/theme-presets.md` — ten small ready-made palettes when the project has no design system.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/tweaks.md` — the 2–6 controls (density, accent, layout variant, motion…) the page declares for the user to turn; the Design tab's Change panel shows one control for each under Controls, elsewhere they stay the page's declared choices.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md` (the full catalogue: `references/craft/anti-ai-slop.md`), `references/critique.md` — defaults to avoid, the review rubric.

## Templates

When the chat has a project line that names a template (a Design project), read its `templates/<id>/GUIDE.md`. The page `artifacts/<id>/<id>.html` is already
the template's example, with its assets beside it: build on it — edit it in place with `workspace_replace` (rename the
folder with `workspace_move` if you want another name), and never retype or recreate it, nor copy GUIDE.md or a second
copy of the example into `artifacts/`. Only when that page is not in this chat's `artifacts/` (a later chat of the
design), start the page as a copy of the example: `read_skill_file` with `path` the example file (or the template's
folder: its example page becomes the named file, the assets sit beside it, GUIDE.md stays behind) and `to`
`artifacts/<id>/<id>.html` — byte for byte, no tokens, so even a 500 KB example is no problem. Read the parts you
change from the page.
Without one, start from the template that fits the brief — or from scratch when none does:

- `templates/finance-report` — Financial report: a quarterly report page — KPI masthead, revenue and cost charts, P&L summary and outlook.
- `templates/eng-runbook` — Engineering runbook: a dark operations page — service summary, alerts, procedures with commands and an incident checklist.
- `templates/pm-spec` — Product spec: a PRD on one page — problem, goals, metrics, user stories, rollout and open questions.
- `templates/blog-post` — Article: a long-form article with masthead, hero placeholder, pull quotes and author byline.
- `templates/digital-eguide` — Digital e-guide: a creator-style e-guide preview — a cover page and a lesson spread.
- `templates/meeting-notes` — Meeting notes: meeting minutes with attendees, agenda, decisions, action items and next meeting.
- `templates/invoice` — Invoice: a printable invoice — sender, recipient, line items, tax and totals, payment details.
- `templates/clinical-case-report` — Clinical case report: a structured medical case report — presentation, history, findings, assessment and plan.
- `templates/hr-onboarding` — Onboarding plan: a new-hire onboarding page — first-week schedule, people, learning track and checklist.
- `templates/team-okrs` — OKR tracker: a quarter's OKRs — objectives, key results as progress bars, owners and status.
- `templates/critique` — Design review report: a scored design critique — five dimensions, a radar chart, evidence and fixes.
- `templates/field-notes-editorial-template` — Field notes report: a magazine-style one-page report — serif hero, pastel insight cards and a chart panel.
- `templates/release-notes-one-pager` — Release notes: a release-notes page — highlights, added, fixed, breaking changes, known issues, upgrade.
- `templates/data-report` — Data report: a data report page — KPI cards with sparklines, Chart.js charts, a table and insights.
- `templates/doc-kami-parchment` — Kami document: a print-grade document on warm parchment — ink-blue accent and one serif family.
- `templates/article-magazine` — Magazine article: a long-form magazine essay — serif headline, pull quotes and a quiet reading column.

## Before you build

When the brief leaves open the reader, the tone or the paper format (A4 or Letter, portrait or
landscape), ask those decisions once with `request_user_input` — a `questions` list of up to
three `choice` steps with 2–4 options each — before writing anything. A brief that already
answers them goes straight to building; never ask in prose and never ask twice.

## Build

1. Outline first: title page, optional contents, sections with headings that state their point,
   closing (summary, next steps, sources or appendix as the content needs).
2. Write to `artifacts/<short-name>/<short-name>.html`. A document is long: create the file with
   `workspace_create` (head, styles, title page, first section) and add the remaining sections
   with `workspace_append`, one or two per call.
3. Screen: a centred reading column of about 60–75 characters, generous line height (1.5–1.7 for
   body), a clear 3–4 level heading scale from the design system (`references/page-tokens.md`).
   The page reflows on a phone (no fixed paper width on screen, no sideways scrolling at 390 px):
   the paper width applies in `@media print` and to the screen sheet only above phone width. A
   print-only document that the brief says nobody reads on a screen is the one exception.
4. Print is part of the design, not an afterthought:
   - `@page { size: A4; margin: 18mm 16mm; }` (or the agreed format), and a print stylesheet
     that drops screen-only chrome (sticky navigation, shadows, background fills that waste ink).
   - `break-before: page` for the title page and each top-level chapter; `break-inside: avoid`
     on figures, tables, callouts and quotes; `break-after: avoid` on headings.
   - Repeat table header rows (`thead { display: table-header-group; }`); keep links readable
     in print (show the URL of external links after the text with `a[href^="http"]::after`).
   - Text at least 10 pt in print; colors that keep contrast on white paper.
5. Contents: when there are five or more sections, add a contents list that links to the
   section ids. Figures and tables get numbered captions.
6. Real content from the brief, attached files or the conversation; anything missing is a
   labelled placeholder, never an invented figure or quote. No remote images — labelled
   placeholder blocks with the intended size instead.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new folder for a variant.

## Edit

Comments, picked elements and follow-ups change one section or element: use `artifact action=patch` or
`workspace_replace` with a unique snippet of it. Rewrite the whole file only for a new direction.

## Check before you finish

Read the render check line in the conversation (silence means it found nothing), and run
`workspace_browser_verify` once with `device: "phone"` and once with `device: "desktop"`. Then check the print view in your head section
by section: no heading stranded at the bottom of a page, no figure split across pages, no
screen-only element left in print. Run `references/critique.md` (hierarchy and craft first for
documents). Reply briefly: sections, page format, placeholders open, and 2–3 concrete next steps
(for example exporting the PDF).
