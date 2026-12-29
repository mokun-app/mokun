---
name: design-app-mockup
description: Design project skill for app mockups — iPhone, iPad or desktop app screens in a realistic device frame, built from the project's template and design system.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# App mockup

The output is **HTML in a device frame, sized to the brief**. A sketch, a draft or a single screen
("the settings screen", "the home view") is that one screen in the frame, with its states. A phone
app, a flow or an onboarding — or any brief that asks for navigation, flows or a prototype — runs as
one clickable app inside one device frame, not as a row of pictures.
The preview switches between iPhone, iPad and desktop sizes. When your workspace context has a project line (a Design project), it names the template, if any; the project's design system, when it has one, is used in full
as `references/page-tokens.md` says.

## Files in this skill (read with `read_skill_file`)

- `references/craft/state-coverage.md`, `references/craft/laws-of-ux.md`, `references/craft/accessibility-baseline.md` — real states, touch targets, contrast.
- `references/prototype-shell.md` + `references/prototype-shell.html` — the shell every phone prototype runs on: screens, tabs, push/back, sheets, swipe carousels, forms with real states, and `Proto.audit()` for the click-through. Read the guide before you build a phone app, a flow or an onboarding.
- `references/device-frames.html` — iPhone, Android, macOS and browser window frames (the iPhone one is inside the shell); never draw a frame by hand.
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

- `templates/interactive-app` — Clickable app: a five-screen phone app with tab bar, detail push, a cook-mode pager, a bottom sheet and shared state — warm, editorial, light.
- `templates/onboarding-pager` — Welcome carousel: swipeable slides with dots, skip, a final call to action and two permission screens — warm and illustrated.
- `templates/onboarding-stories` — Welcome stories: a dark, story-style intro with segmented progress, tap zones, an interest picker and a permission sheet.
- `templates/settings-profile` — Settings and profile: a profile with edit, password, notification and appearance screens, real form states and confirm dialogs.
- `templates/mobile-app` — Phone screen: one app screen in a realistic phone frame — the start for a brief that asks for one screen.
- `templates/mobile-onboarding` — Onboarding overview: three static phone screens side by side — only when the user asks for an overview board.
- `templates/web-prototype` — Web app prototype: a clean desktop web prototype — header, sections and a call to action on a calm neutral system.
- `templates/web-prototype-taste-soft` — Soft premium web app: silver-cream canvas, double-bezel cards and soft spring motion — a premium, calm product page.
- `templates/login-flow` — Login screens: a clean mobile sign-in screen — the base for login, sign-up, reset and two-factor flows.
- `templates/gamified-app` — Gamified app: three phone frames of a quest-and-XP habit app on a dark showcase stage.
- `templates/dating-web` — Dating dashboard: a consumer dashboard with a ticker, headline KPIs and a matches chart — editorial and restrained.
- `templates/kanban-board` — Kanban board: a sprint board with columns, cards, assignees and a filter bar.
- `templates/dashboard` — Analytics app: an admin dashboard screen — sidebar, top bar, KPI cards and a chart.
- `templates/social-media-dashboard` — Social analytics: a dark creator dashboard with a platform switcher, KPIs, a growth chart and a top post.
- `templates/social-media-matrix-tracker-template` — Social matrix tracker: a cinematic dark analytics panel for many social accounts — charts, hover insights, range compare.
- `templates/trading-analysis-dashboard-template` — Trading terminal: a dark trading-analysis screen — positions, signals, charts and an order panel.
- `templates/mockup-device-3d` — Device showcase: an iPhone and a MacBook in 3D-style frames with real HTML on their screens.

## Before you build

When the brief leaves open who the design is for, its tone or its structure, ask those decisions
once with `request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options
each — before writing anything. A brief that already answers them goes straight to building; never
ask in prose and never ask twice.

## Build

1. With a template, read its guide and seed. Pick the layout that fits the screen's one job; for
   phones, tablets and desktop windows use a frame from the template or
   `references/device-frames.html` — never draw a status bar or window controls by hand.
   Build what the brief names and no more. One screen asked for: one screen in the frame — the
   shell's frame and styles are fine to use, but no extra screens, flows, sheets or tabs the brief
   did not ask for; a control that would lead elsewhere may stay a plain control. A brief for one
   screen starts from a one-screen template, or takes one screen's markup and the device frame from a
   template marked as a prototype — never that template's shell runtime. A phone app, a
   flow or an onboarding is **one interactive app in one iPhone frame**: read
   `references/prototype-shell.md`, copy `references/prototype-shell.html` (or the template that
   fits) and replace its screens. Do not lay out several frames side by side with captions unless
   the user asks for an overview board of the screens.
2. Write to `artifacts/<short-name>/<short-name>.html`: copy the template's example or the shell
   starter byte for byte (`read_skill_file` with `to`), then change the screens with
   `artifact action=patch` / `workspace_replace`. A page from scratch: the seed's frame and styles first
   with `workspace_create`, then the screen content with `workspace_append`.
3. Use the design system as `references/page-tokens.md` says: the seed's defaults yield to the
   linked stylesheet, never rebind them. One accent color, used sparingly.
4. Real states: believable content, and for the screens you build the empty, loading and error
   state of those that can have one — reachable inside the app (an empty search, a skeleton while
   a list loads, a failed save with a retry), never a separate labelled frame and never fake data.
5. Tap targets at least 44 px; text contrast at least 4.5:1; no external images (labelled
   placeholders instead).

In a prototype every control does something believable: it navigates, changes shared state, opens
a sheet or says why it cannot. Screens that belong to one flow share one store, so a favourite set
on a detail shows on the list. On a single screen the controls the brief names (toggles, rows,
buttons) work in place; the rest need no destination. Directions differ in structure — navigation model, screen order, what the first
screen is, how a carousel moves — not only in colour.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs labelled by their titles; elsewhere they are sibling pages of that folder. Never start a new folder for a variant.

## Edit

A comment or a picked element names one picked element: change it with `artifact action=patch` or `workspace_replace`;
keep the frame untouched.

## Check before you finish

Follow `references/verification.md` and the "Verify by clicking through" section of
`references/prototype-shell.md`: `Proto.audit()` reports `ok: true`, and you have clicked the
controls the brief names — for a multi-screen prototype the paths it asks for (tabs, pushes,
sheets, forms, the carousel to its end), not every control. Then
`references/critique.md` with app weighting (function and craft first). Reply briefly: screens
made, placeholders open, and 2–3 concrete next steps.
