---
title: Engineering runbook
description: A dark operations page — service summary, alerts, procedures with commands and an incident checklist.
---

# Engineering runbook

**Look.** Dark navy-black (`#0c0e14`) with light text, mint accent for commands, amber and red for warnings; mono for code.

**Best for.** runbooks, on-call guides, SRE and ops documentation.

**Structure of the example.** service summary → dependencies → alerts table → common procedures with copyable commands → on-call → incident checklist.

## Use it

- Start from `templates/eng-runbook/example.html`: keep its structure, spacing and craft; replace every word, number and
  name with the brief's content (labelled placeholders where content is missing).
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Commands are exact and copyable; every alert says what to do first; no invented hostnames or URLs — placeholders instead.
