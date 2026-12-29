---
name: design-blank
description: Design project skill for free-form pages — one HTML page shaped only by the brief and the project's design system, with no preset structure.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Blank page

This skill has **no preset**: the output is whatever HTML page the brief describes — a poster, a one-off layout, a component study, a visual idea. The preview shows it live beside the chat (at phone, tablet and desktop widths). The project's design system, when it has one, is used
in full as `references/page-tokens.md` says; without one, choose a small deliberate palette and
one type pairing.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography.md`, `references/craft/color.md`, `references/craft/accessibility-baseline.md`, `references/craft/animation-discipline.md`.
- `references/device-frames.html` — iPhone, Android, macOS and browser window frames to show a screen in context; never draw a frame by hand.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
- `references/theme-presets.md` — ten small ready-made palettes when the project has no design system.
- `references/visual-philosophy.md` — for a poster, cover, social image or art piece whose brief gives a subject or mood rather than content: a short visual philosophy first, then a mostly-visual composition.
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

- `templates/magazine-poster` — Magazine poster: a newsprint editorial poster — dateline, oversized serif headline with a struck word, numbered sections.
- `templates/social-carousel` — Social carousel: three 1080×1080 cards whose headlines connect across the series — on a dark stage.
- `templates/swiss-creative-mode-template` — Creative mode board: a Swiss-style framework poster — four bold numbered cards and stacked bars.
- `templates/poster-hero` — Release poster: a vertical poster with a warm gradient, a big word mark and release details.
- `templates/card-quote` — Quote card: a share card for a post — a big serif quote on a dark warm gradient.
- `templates/card-knowledge` — Knowledge cards: a swipeable series of tall knowledge cards — tips, numbers and a soft gradient.

## Before you build

A blank project has the least structure, so the brief carries everything. When it leaves open
what the page is for, who sees it or its format (screen size, print, a fixed canvas), ask those
decisions once with `request_user_input` — a `questions` list of up to three `choice` steps with
2–4 options each — before writing anything. A brief that already answers them goes straight to
building; never ask in prose and never ask twice.

## Build

1. Decide the format first and state it in an HTML comment at the top of the file with your
   other assumptions: a responsive page, a fixed canvas (for example 1080×1350 for a social
   post, centred and scaled to the window) or a printable page (`@page` size and margins).
2. Write to `artifacts/<short-name>/<short-name>.html` — one self-contained file. Short pages go
   in one `artifact action=create` call; longer ones start with `workspace_create` (head, styles, first
   section) and grow with `workspace_append`.
3. Use the design system as `references/page-tokens.md` says (or your own role defaults without
   one) and nothing else. At most two
   type families; scripts, styles and fonts only from the usual library CDNs or inline; no
   remote images — labelled placeholder blocks instead.
4. Make one deliberate decision the brief invites (scale, rhythm, a single bold color, a type
   treatment) rather than many safe ones.
5. Interactive parts must work; anything decorative must not block clicks or scrolling.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new folder for a variant.

## Edit

A comment or a picked element names one picked element: change it with `artifact action=patch` or `workspace_replace`.

## Check before you finish

Read the render check line in the conversation and fix a blank screen or script error first.
Then run `references/critique.md` (function and originality first for a free-form page). Reply
briefly: what the page is, the format you chose, placeholders open, and 2–3 concrete next steps.
