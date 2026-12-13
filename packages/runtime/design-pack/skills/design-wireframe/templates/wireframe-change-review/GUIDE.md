---
title: Change review wireframe
description: A current-versus-proposed screen pair in grey skeleton blocks, with state and mobile views and a "what to decide" list.
---

# Change review wireframe

A layout reference for the board, not a page to copy: this project draws wireframes on a Mokun
whiteboard. Read `templates/wireframe-change-review/example.html` for the conventions, then build the
same structure with the board's frames, boxes, labels and connectors.

**Look.** Off-white page (`#f2f2ef`), Arial, hard 1 px ink rules, white screen plates, text as grey bars of different widths, avatars as plain circles, one filled black button for the primary action and a dashed note box; no brand color at all.

**Best for.** reviewing one product change before it is built: where an action lives, which states exist, how it behaves on a phone.

**Structure of the example.** header strip with the change's name and status → headline stating the proposal → three views (current / proposed, states, mobile) → a review board: two or three screen plates side by side (Current, Proposed, Saved) beside a "What to decide" list of questions.

## Carry over

- Put the current and the proposed screen in the same frame row at the same size so differences are visible at a glance; label each plate with what changes.
- Draw content as skeleton bars and circles, not real text, except the labels that carry the decision (button names, role names); mark the changed element with the one filled shape.
- Cover the states the change creates (selected, saved, blocked) as extra frames, and the phone layout as its own frame.
- Turn the open questions into a numbered list or sticky notes beside the frames, each ending in a question mark and naming what it blocks.
- Use invented sample people and data, and say so in a small note ("synthetic data").
- The comment at the top of the example's `<body>` is its author's working notes; it is not part of the conventions.

**Rules.** No color except for annotations, no imagery, no brand styling; every frame has a label; the decision the review asks for is written at the top.
