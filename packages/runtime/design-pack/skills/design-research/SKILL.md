---
name: design-research
description: Design project skill for research pages — a researched, sourced report as one designed HTML page, every claim linked to the source it came from.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Research

The output is **a researched report as one designed HTML page**: the question, the answer, the evidence and the sources, laid out so a reader can check every claim. The preview shows it live beside the chat and the preview exports it as PDF. The project's design system,
when it has one, is used in full as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography-hierarchy-editorial.md` — long-form reading type.
- `references/craft/color.md`, `references/craft/accessibility-baseline.md`.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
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

- `templates/research-decision-room` — Research decision room: messy research turned into an evidence ledger, theme map, confidence heatmap and decision memo.
- `templates/research-experiment-readout` — Experiment readout: a decision-first readout of one experiment — headline metric, metric table, funnel bars, guardrails and next steps.

## Before you build

When the brief leaves open the exact question, the reader (expert or newcomer), the scope
(region, period, depth) or the language of sources, ask those decisions once with
`request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options each —
before researching. A brief that already answers them goes straight to work; never ask in prose
and never ask twice.

## Research first, then design

1. Research before writing the page:
   - `deep_research` for a question that needs many sources, angles or a comparison — it
     searches, reads and returns evidence with its sources;
   - `web_search` + `web_fetch` for a narrow question, to fill a gap, or to read a page the user
     named;
   - the user's own files and the conversation count as sources too (`workspace_read`).
2. Keep a source list while you go: title, publisher, date, URL. Prefer primary and official
   sources, note the date of every figure, and note where sources disagree.
3. Only claims you found go on the page. If something could not be confirmed, say so on the
   page — never fill a gap with a plausible guess.

## Build

1. Structure: title and the question; a short answer up front (3–5 sentences or bullets, the
   key takeaways); then sections of evidence, each with a heading that states its finding;
   comparisons as tables; caveats and open questions; sources at the end.
2. Cite every factual claim inline with a numbered marker that links to its entry in the
   sources list (`<sup><a href="#src-3">3</a></sup>`), and every source entry links out to its
   URL with publisher and date. Numbers in tables cite their source in a caption or column.
3. Write to `artifacts/<short-name>/<short-name>.html`. A report is long: create the file with
   `workspace_create` (head, styles, summary) and add sections with `workspace_append`.
4. Design for reading: a centred column of about 60–75 characters, a clear heading scale from
   the design system (`references/page-tokens.md`), figures and tables wider than the text where useful.
   Charts only from data you found — as inline SVG or a chart library from the usual CDNs —
   each with a caption and a source.
5. Print: `@page` margins, `break-inside: avoid` on tables and figures, external link URLs shown
   after the link text in print so the PDF keeps its sources.
6. Write in the user's language; quote sources sparingly and briefly, in quotation marks.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — for example an executive brief and a full report. Never start
a new folder for a variant.

## Edit

Follow-ups that need new facts research them first, then change the affected section with
`artifact action=patch` or `workspace_replace` and update the sources list in the same change.

## Check before you finish

Every marker resolves to a source entry, every source entry has a working URL and a date, and
no claim stands without one. Run `references/critique.md` (function and hierarchy first: the
answer is findable in seconds, the evidence is checkable). Reply briefly: the answer in one
sentence, how many sources, what stays uncertain, and 2–3 concrete next steps.
