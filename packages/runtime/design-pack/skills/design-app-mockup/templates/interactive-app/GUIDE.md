---
title: Clickable app
description: A five-screen phone app that really works — tab bar, detail push, cook-mode pager, bottom sheets and shared state.
---

# Clickable app

**Look.** Warm paper canvas, near-black olive ink, one herb-green accent with a saffron spark; a serif display (Iowan Old Style / Palatino) over system sans; large radii, hairline shadows, tinted photo placeholders. A meal planner called Fennel — replace the subject, keep the mechanics.

**Best for.** a whole mobile app shown in one iPhone frame: home, browse with search and filters, a list the user edits, a detail page that pushes, a step-by-step mode, a profile with settings.

**Structure of the example.** one `.df-iphone` with the prototype shell → four tab roots (Today with a day strip and meal slots, Recipes with search, filter chips, a loading skeleton and an empty state, Shopping with a checklist, progress and undo, You with a stepper and switches) → pushed Recipe detail (servings stepper rescales the ingredients, heart, "add to list" with a toast action) → Cook mode (swipe pager with segmented progress, timers, finish logs a cooked meal) → sheets: pick a recipe, add an item (validated form), a sign-out modal. One store ties them together: a heart set on the detail shows on the list, a diet switch hides recipes, ingredients land on the shopping list and in the tab badge.

## Use it

- Read `references/prototype-shell.md` first, then copy `templates/interactive-app/example.html` to `artifacts/<name>/<name>.html` (`read_skill_file` with `to`). Never retype it. Change the data (`RECIPES`, the starting `state`), the copy and the tokens; keep the shell blocks (`data-mokun-shell`) untouched.
- The app's subject is yours to replace: another list-and-detail domain (workouts, plants, tickets) keeps the same screens. Change **structure** when the brief asks for a different direction — a left-aligned large-title list instead of cards, a bottom-sheet-first home, a single-stack app without tabs — not just colour.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Every control changes something visible; the empty, loading and error state of each list exists and can be reached; all tap targets are at least 44 px; photos are labelled placeholders; `Proto.audit()` reports `ok: true` and you have clicked each path (see the verify section of `references/prototype-shell.md`). The screen list beside the phone is for review — keep it or remove the `<aside class="ps-jump">`, but the app itself must never depend on it.
