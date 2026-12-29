---
name: design-website
description: Design project skill for websites and landing pages — one responsive HTML page built from the project's template and design system.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Website / landing page

The output is **one responsive web page as HTML**, shown live beside the chat (the preview switches between phone, tablet and desktop widths). When your workspace context has a project line (a Design project), it names the template, if any; the project's design system, when it has one, is used in full as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

- `references/craft/typography.md`, `references/craft/color.md`, `references/craft/accessibility-baseline.md`, `references/craft/form-validation.md`.
- `references/motion.md` — rhythm, easing and the pitfalls that break animations.
- `references/device-frames.html` — iPhone, Android, macOS and browser window frames to show a screen in context; never draw a frame by hand.
- `references/prototype-shell.md` + `references/prototype-shell.html` — only when the brief is a clickable phone-sized prototype of a site or web app inside the iPhone frame (several screens, tabs, forms, carousels): the shell's screens, navigation, sheets, pagers and forms. A normal responsive page does not use it.
- `references/icons.md` — when and how to use icons (Phosphor).
- `references/page-tokens.md` — how a page uses the project's design system (linked tokens, every role, logos), or the role defaults a page writes without one.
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

- `templates/saas-landing` — SaaS landing: a complete product landing page — hero, features, proof, pricing and call to action.
- `templates/waitlist-page` — Waitlist page: a minimal pre-launch page with an email capture and one bold decorative layer.
- `templates/pricing-page` — Pricing page: plan tiers, a feature comparison table and an FAQ on one page.
- `templates/docs-page` — Documentation page: a docs article with side navigation, the article and an on-page table of contents.
- `templates/kami-landing` — Kami paper one-pager: warm parchment, ink-blue accent and one serif weight — a print-grade studio or white-paper page.
- `templates/web-prototype-taste-editorial` — Editorial minimal site: warm monochrome canvas, serif display and hairline borders — a quiet, literary product site.
- `templates/faq-page` — FAQ / help center: an FAQ page with search, category filters and accessible accordions.
- `templates/aster-atelier` — Atelier site: a cinematic creative-studio site — classical painted imagery, cobalt sky and an elegant serif.
- `templates/web-prototype-taste-brutalist` — Brutalist print site: industrial Swiss print on the web — newsprint, monolithic grotesk and hazard red.
- `templates/contact-widget` — Contact widget: a floating chat / contact widget — welcome screen, links, meeting button and message field.

## Before you build

When the brief leaves open who the design is for, its tone or its structure, ask those decisions
once with `request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options
each — before writing anything. A brief that already answers them goes straight to building; never
ask in prose and never ask twice.

## Build

1. With a template, read its guide and its example or seed. Decide the page's one goal and its main action; the
   first screen must say what this is and what to do.
2. Write to `artifacts/<short-name>/<short-name>.html`: structure and styles with
   `workspace_create`, further sections with `workspace_append` (or one `artifact action=create` call
   when the page is short).
3. Mobile first: the layout must work at 390 px and at 1280 px without horizontal scrolling;
   use fluid type (`clamp()`) and the design system's spacing scale.
4. Copy in the user's language, specific to the brief. No invented numbers, logos or
   testimonials — labelled placeholders instead.
5. One source for each fact: a script that needs a value the page shows (opening hours, a price, a
   date) reads it from the visible markup (a `data-*` attribute or the text), never from a copy of
   its own, and the meta description repeats no fact that may change.
6. Forms are visual only unless the user asks otherwise; still give them labels and states.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new folder for a variant.

## Edit

A comment or a picked element names one picked element: change it with `artifact action=patch` or `workspace_replace`.

## Check before you finish

Run `references/critique.md` with website weighting (function and hierarchy first). Reply
briefly: sections, placeholders open, and 2–3 concrete next steps.
