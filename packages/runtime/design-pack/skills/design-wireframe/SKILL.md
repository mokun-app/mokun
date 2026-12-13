---
name: design-wireframe
description: Design project skill for wireframes and flows — low-fidelity screens and user flows on a Mokun whiteboard.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# Wireframe

The output is a **wireframe on a whiteboard**: boxes, labels and connectors that show structure and flow, not visual style. The preview shows the board live beside the chat.

## Templates

Wireframe templates are layout references for the board, not pages to copy. When the chat has a project line that names one (a Design project), read its `templates/<id>/GUIDE.md` and example first; without one, start from the one
that fits the brief — or from scratch:

- `templates/wireframe-annotated` — Annotated wireframe: a desktop page in grey boxes with numbered pins and a spec panel of notes.
- `templates/wireframe-greybox` — Greybox blueprint: crisp grey blocks, crossed image boxes and text bars — a structural blueprint of a page.
- `templates/wireframe-mobile-flow` — Mobile flow board: three or four phone screens in a row, joined by numbered arrows — a user flow.
- `templates/wireframe-sketch` — Sketch wireframe: hand-drawn wireframe on graph paper — marker tones, sticky notes and variant tabs.
- `templates/wireframe-change-review` — Change review wireframe: a current-versus-proposed screen pair in grey skeleton blocks, with state and mobile views and a "what to decide" list.

## Before you build

When the brief leaves open who the design is for, its tone or its structure, ask those decisions
once with `request_user_input` — a `questions` list of up to three `choice` steps with 2–4 options
each — before writing anything. A brief that already answers them goes straight to building; never
ask in prose and never ask twice.

## Build

1. Call `get_artifact_craft` with family `whiteboard` once for the board conventions.
2. Create the board with `create_whiteboard_artifact`: one frame per screen, grey boxes for
   content areas with a short label of what goes there, real headings and button labels from the
   brief, connectors for the flow between screens.
3. Keep it low fidelity on purpose — no colors except one for annotations, no images, no icons
   beyond simple shapes. The design system matters later, not here.
4. Add sticky notes for open questions and assumptions instead of guessing hidden requirements.

## Directions and variants

For more directions, create each board with an explicit `path` in the **same folder** as the first
one (`artifacts/<short-name>/<direction>`) and a title that names the direction — the Design tab's preview shows the boards of one folder as variant tabs; elsewhere they are sibling boards of that folder.

## Edit

Comments and picked elements refer to one element or frame: change it through the whiteboard's edit operations, keep
the rest of the board as it is.

## Files in this skill (read with `read_skill_file`)

- `references/craft/laws-of-ux.md`, `references/craft/state-coverage.md` — flows and states.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

Reply briefly when done: screens, flow, open questions, and 2–3 concrete next steps.
