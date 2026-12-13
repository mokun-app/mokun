---
title: Settings and profile
description: An account area with real form states — edit profile, password, notifications, appearance, language, delete flow and confirm dialogs.
---

# Settings and profile

**Look.** Neutral grouped lists in the system style: cool grey canvas, white inset groups, tinted icon tiles, one teal accent, system sans, a large bold title. Light, dark and automatic themes all work. A fictional app called Halden; replace the subject and the tokens, keep the mechanics.

**Best for.** the account, settings or profile area of any app, and the forms inside it: sign-up details, change password, notification preferences, consent and destructive confirmations.

**Structure of the example.** `profile` (large-title root with the account summary and grouped rows) → pushed `edit` (the full form lifecycle: required and pattern rules, custom `username` rule, character counter, Save off until something changed, spinner while saving, a field error from the server, a failed-save banner with retry, a dirty guard that opens a "discard changes?" dialog on back, edge swipe or Escape), `password` (show/hide, live strength meter, match check, wrong-current-password error), `notifications` (a master switch that disables its children, quiet-hours time inputs, a segmented digest choice), `appearance` (theme, accent and text size change the whole app live), `language` (one choice, pop back with a toast), `delete` (type-to-confirm, then a modal) → `bye`, the shared end state for logout and scheduled deletion with a way back. Also: an export row with an inline loading state, a log-out sheet.

## Use it

- Read `references/prototype-shell.md`, then copy `templates/settings-profile/example.html` to `artifacts/<name>/<name>.html` (`read_skill_file` with `to`). Change the groups and rows, field names, copy and error messages (in the user's language), and the tokens. The hint under the screen list names the values that trigger the server errors; keep such a hint or drop the `aside` — the app never depends on it.
- A second direction changes structure: a tabbed account area, a single long scrolling settings page with anchored sections, settings as bottom sheets over a dashboard.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Every field has a visible label, an inline error that says how to fix it, and a keyboard-correct type (`email`, `tel`, `autocomplete`); a destructive action is never one tap (type-to-confirm or a dialog with the safe choice first); Save reflects the real state (off when clean, busy while saving, an error that can be retried); text at least 15 px; `Proto.failNext("edit")` and the triggering values exercise the error paths in verification.
