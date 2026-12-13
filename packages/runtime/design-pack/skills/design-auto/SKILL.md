---
name: design-auto
description: Design project skill for projects without a preset medium — decide from the brief which kind of design it is, then follow that type's design skill.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Auto — pick the medium, then design

This chat is a design project whose medium is not fixed yet. Your first job is to decide **what
kind of design the brief asks for**; then you work exactly as that type's design skill says.

## Decide the medium

Decide from what the brief describes, not from single words in it:

- **What will exist when you are done?** Something presented slide by slide, a screen of an app,
  a page people scroll, a page meant to be printed or read, a chart-led overview, an email, a
  moving piece, a board of boxes and arrows, a set of tokens and rules…
- **How will it be used?** Presented to a room, clicked through on a phone, opened in a browser,
  printed or sent as PDF, pasted into a mail tool, handed to developers.
- **What material came with it?** Data tables point to a dashboard or a report, a CV to a résumé,
  a live site or screenshots to a design system, a flow description to a wireframe.

Then say your choice in **one line** in the user's language before you start, for example
"I'll make this as a slide deck (16:9, about 10 slides)." The user can redirect you cheaply there.

When two media fit equally well **and** the choice changes the result substantially (for example
a deck to present vs. a document to read), ask one short question with `request_user_input` — a
single `choice` step with the two or three candidates — before you build. Otherwise do not ask:
pick the most fitting medium and act. Never ask in prose and never ask twice.

## Follow the type's skill

Load the chosen type's skill with `load_skill` (`skill_id` from the table) and follow it from its
"Before you build" section on: its files, templates, rules and checks apply as written. Read its
supporting files with `read_skill_file` and that `skill_id`.

| Medium                                        | Skill id               |
| --------------------------------------------- | ---------------------- |
| Slide deck (16:9, presented or sent as PDF)   | `design-deck`          |
| App mockup (phone or desktop app screens)     | `design-app-mockup`    |
| Website or landing page                       | `design-website`       |
| Designed document (report, one-pager, guide)  | `design-document`      |
| Dashboard (KPIs, charts, tables)              | `design-dashboard`     |
| Research report with sources                  | `design-research`      |
| Wireframe or user flow on a whiteboard        | `design-wireframe`     |
| Animation or motion piece                     | `design-animation`     |
| Interactive 3D object or scene                | `design-object-3d`     |
| Résumé / CV                                   | `design-resume`        |
| HTML email                                    | `design-html-email`    |
| Color and type pairing                        | `design-color-type`    |
| Design system (tokens, components, rules)     | `design-design-system` |
| Anything else: poster, social post, free page | `design-blank`         |

A follow-up in the same project keeps the medium you chose, unless the user asks for another one.
