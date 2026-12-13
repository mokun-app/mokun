---
title: Welcome stories
description: A dark, story-style intro — segmented progress, tap zones, hold to pause — then a sound picker, bedtime setting and a permission sheet.
---

# Welcome stories

**Look.** Night-blue canvas with a faint star field, hairline-thin large type (weight 200), one moon-yellow accent, calm motion (a glowing moon, drifting bars). A sleep-sounds app called Nightjar; replace the subject and the palette, keep the mechanics.

**Best for.** an onboarding that feels like stories: short, text-led beats that advance by themselves, followed by two or three real setup steps. Use it when the brief wants a quieter, more editorial first run than a swipe carousel — or when the app is dark by nature.

**Structure of the example.** `stories` (a fade pager with `data-autoplay`, segmented progress that fills per story, left/right tap zones, press-and-hold pauses, close to skip; the last story shows the call to action and the end of the last segment moves on by itself) → `sounds` (a multi-select grid with a limit of three, a live counter, a toast when the limit is hit, Continue disabled while empty) → `bedtime` (a time stepper, a segmented radio whose value drives a derived "fades in at" line) → a permission **bottom sheet** with two real switches (not a full pre-permission screen) → `tonight`, a mixer with one range input per chosen sound, a play toggle with animated bars, a sleep-timer segmented control, and a replay of the intro.

## Use it

- Read `references/prototype-shell.md`, then copy `templates/onboarding-stories/example.html` to `artifacts/<name>/<name>.html` (`read_skill_file` with `to`). Change the stories' copy, `SOUNDS`, the starting `state`, the tokens and the permission wording; the number of stories is the number of `<section class="st">` (segments follow).
- Structure differs from `templates/onboarding-pager` on purpose: auto-advancing stories with tap zones instead of a swiped carousel with dots; setup steps as pushed pages and a sheet instead of full-screen pre-permission pages. Another direction should again change structure, not just colour.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Stories are 3–5 seconds of reading (`data-autoplay` in ms) and never the only way forward: tap zones, a skip, and a final button exist. Under reduced motion nothing auto-advances and the current segment shows full. A range input is never re-created while dragged: keep values out of the HTML string a `Proto.view` returns and bind them with `data-model`. No invented claims — the sounds, times and counts come from the brief or are labelled placeholders.
