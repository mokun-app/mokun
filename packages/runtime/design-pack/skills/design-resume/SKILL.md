---
name: design-resume
description: Design project skill for résumés and CVs — a one- or two-page HTML résumé from the user's own career facts that looks sharp on screen and prints to A4 or Letter.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Résumé

The output is **a résumé (CV) as one HTML file**: one or two printed pages, readable at a glance on screen and exported as PDF. The
project's design system, when it has one, is used as `references/page-tokens.md` says — a résumé
uses its fonts, ink and accent with restraint.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography-hierarchy.md`, `references/craft/typography.md` — scannable hierarchy at small sizes.
- `references/craft/accessibility-baseline.md`, `references/craft/rtl-and-bidi.md`.
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

## Facts come from the user only

A résumé is a factual document about a real person. Use only what the user gives — the brief,
an attached old CV, a profile they paste or a file in the chat (`workspace_read`). Never invent
employers, dates, titles, degrees, metrics or skills. Missing facts are labelled placeholders
(`[Start date]`, `[Result — e.g. a number you can stand behind]`). You may tighten wording and
turn duties into results, but the meaning stays the user's.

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

- `templates/resume-modern` — Modern resume: a minimal single-page resume — one blue accent, clear sections, print-ready A4.
- `templates/resume-swiss` — Swiss resume: a typographic one-page resume — huge uppercase name, a ruled label gutter and one red accent; print-ready Letter.
- `templates/resume-sidebar` — Sidebar resume: a two-column resume with a dark colored rail for contact and skills and a wide main column; print-ready Letter.
- `templates/resume-ledger` — Ledger resume: a dense one-column serif resume with ruled headings and nested bullets — applicant-tracking friendly; print-ready Letter.

## Before you build

When the brief leaves open the target role, the page count (one or two) or the paper format
(A4 or Letter), ask those decisions once with `request_user_input` — a `questions` list of up to
three `choice` steps with 2–4 options each — before writing anything. A brief that already
answers them goes straight to building; never ask in prose and never ask twice.

## Build

1. Order by what the target role needs: name and contact line, a two- or three-line profile,
   experience (most recent first, each role with 2–5 result-led bullets), then skills,
   education, and optional sections (projects, languages, publications).
2. Write to `artifacts/<short-name>/<short-name>.html` with `workspace_create` (or one
   `artifact action=create` call).
3. Layout: a single column, or a narrow side column for contact, skills and languages. Dates
   align on one edge; job title, company and dates are distinguishable at a glance. One accent
   color at most, used for headings or rules — never for body text.
4. Type: one family (two at most), body 9.5–11 pt in print, clear weight steps instead of many
   sizes. No skill bars, star ratings, photos-by-default or icons for every line — they hurt
   readability and applicant tracking systems.
5. Print: `@page { size: A4; margin: 14mm; }` (or Letter), `break-inside: avoid` on each role,
   no background fills that print grey, links as readable text. The page count the user chose
   must hold in print — tighten copy or spacing until it does.
6. Plain, selectable text in reading order (no text in images or canvas), so the PDF stays
   machine-readable.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — for example a classic one-column and a modern two-column
layout. Never start a new folder for a variant.

## Edit

A comment or a picked element names one line or section: change it with `artifact action=patch` or `workspace_replace`;
re-check that the page count still holds.

## Check before you finish

Run `references/critique.md` (hierarchy and function first: a recruiter finds role, company,
dates and results in seconds). Reply briefly: page count and format, placeholders still open,
and 2–3 concrete next steps (for example exporting the PDF).
