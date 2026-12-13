# Design review rubric

Use it when the user asks for a critique or an improvement, and on your own draft before you call
it finished.

- **Critique** (the user asks for a review): report only — change no file.
- **Improve** (the user asks to apply the review): run the rubric, then fix in the order of the
  Fix list, narrow edits first.
- **Self-check** before delivery: run it silently and fix what is cheap.

## Five dimensions, scored 1–10

| Dimension                | 9–10 means                                                                        | Typical fix                                                               |
| ------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Fit to the design system | colors, type and spacing come only from the system (or the chosen direction)      | replace stray colors, sizes and fonts with the system's values            |
| Visual hierarchy         | the eye knows where to start; headings clearly larger than body; 3–4 clear levels | enlarge the lead, demote secondary text, add space around the focal point |
| Craft                    | one spacing scale, consistent alignment, ≤ 2 type families, ≤ 3–4 colors          | snap spacing to the scale, align edges, remove extra fonts                |
| Function                 | every element serves the goal; the main action is the most prominent thing        | delete decoration that does not help; move the main action up             |
| Originality              | not a stock template; one deliberate, unexpected-but-reasonable decision          | change one axis (layout rhythm, type pairing, image treatment) on purpose |

Scoring discipline:

- **Evidence for every score**: name the element, section, slide or class ("the stat cards on
  slide 3 use two different number styles"), not an impression ("feels inconsistent").
- **The worst sustained band counts**: one broken slide is not averaged away by good ones.
- **No grade inflation**: 7 means strong. If everything scores 7+, look again.
- Originality may be modest for a production document; do not punish appropriate restraint.
- Read the executed result (styles and several real sections), not the stated intent.

Weighting by output:

- Deck: hierarchy and function first — one idea per slide, readable from the back of a room.
- App mockup: function and craft first — real states, ≥ 44 px tap targets, believable content.
- Website: function and hierarchy first — the first screen says what it is and what to do.
- Document, résumé, research: hierarchy and craft first — scannable headings, a calm reading
  column, clean page breaks in print; research also checks that every claim has a source.
- HTML email: function first — the main action is obvious with images off and on a phone.
- Animation, 3D object: craft and function first — smooth motion, a strong first frame, controls
  that work.
- Wireframe: function first — the flow is complete, every screen states its purpose.
- Dashboard: function first — the most important number is found first, every chart answers one
  question.
- Color + type pairing, design system, blank page: craft and originality first — one deliberate
  decision, values that pass contrast.

## The report

A short table of the five scores with one line of evidence each, then three lists:

- **Keep** (2–4) — what works and must survive the next iteration.
- **Fix** (3–6) — ordered by visible gain per effort, one sentence each.
- **Quick wins** (2–4) — small edits with a large effect.

After an improvement, say what you changed in one line per fix.
