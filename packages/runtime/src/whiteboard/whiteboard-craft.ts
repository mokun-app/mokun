/**
 * Craft doctrine for `create_whiteboard_artifact`: the element, frame and op vocabulary of
 * `whiteboard-spec.ts` / `whiteboard-ops.ts`. Kept out of the spec modules because the
 * editor core bundles those. Served on demand by `get_artifact_craft`
 * (`design/artifact-craft-policy.ts`).
 */

export const WHITEBOARD_CRAFT_DOCTRINE = `# Whiteboard craft

## Job
A shared board: you place content, the user moves, edits, and comments on it live — then you keep working on the SAME board. Mini-Miro, not a finished page. There is no "done" gate; a board with empty frames for a workshop is a valid result.

## Create (short form)
\`whiteboard: {title, board?: {color}, frames: [{name, elements: [...]}]}\`
Example: \`{title: "Retro", frames: [{name: "Went well", elements: [{sticky: "Fast CI", color: "green"}, {sticky: "Pairing"}]}, {name: "Improve", elements: [{sticky: "Flaky tests", color: "pink"}]}]}\`
- Elements are flat: \`{sticky: "Idea", color: "pink"}\` (the workshop primitive — yellow, pink, green, blue, orange, purple, gray), \`{text: "…", size?: 28, color?, bold?}\`, \`{bullets: ["…", "…"]}\`, \`{shape: "roundRect", color: "#d0ebff", text?: "Label"}\`, \`{points: [{x, y}, …]}\`.
- Shapes hold centered text: rect, roundRect, ellipse, triangle, diamond, parallelogram, hexagon, star, cylinder, callout, blockArrow (and line, which has none). Flowcharts = shapes with text + connectors: diamond for decisions, cylinder for data, parallelogram for input/output.
- Positions are optional. Without \`x/y/w/h\` elements stack top-down and the frame grows to fit. Give coordinates only when layout matters (frame-relative; frames in board pixels).
- Frames are optional containers (as in Miro): top-level \`elements: [...]\` are free items in board pixels — right for a diagram or mind map that needs no frame.
- More kinds: \`{table: [["Goal","Owner"],["…","…"]], header: true}\`, \`{card: "Title", text?, assignee?, due?: "YYYY-MM-DD", color?}\` (task cards for Kanban), \`{emoji: "🎉"}\`. Any item may carry \`rotation\` (degrees), \`group\` (items sharing it move together), \`locked: true\`.
- Mind maps: one item, \`{mindmap: "Topic", children: ["Idea", {text: "Group", children: ["Detail", "…"]}]}\` — nodes are sized to their text, branches colored and balanced left/right around the root. No coordinates, shapes, or connectors: a map built from hand-placed boxes overlaps and never re-lays out. Put it in top-level \`elements\` (a free map) or in a frame; on an existing board send \`{op: "add", mindmap: "Topic", children: [...]}\`. To grow a map, send it again (or \`{op: "add", mindmap: "<a branch's words>", children: ["New"]}\`): nodes are matched by their words, new ones are added, the map is laid out again. Keep node text short (2–5 words); 3–7 branches, 2–5 children each. The user extends it with Tab (child) and Enter (sibling).
- Name frames for what they hold ("Went well", "Risks", "Schedule"), not layout nouns.

## Change an existing board — use ops
Send only what changes; ops apply to the board as saved, including the user's edits:
- \`{op: "add", frame: "Ideas", text: "Offline mode"}\` (a named frame that does not exist yet is created) · \`{op: "add", frame: "board", shape: "diamond", text: "Ship?", x, y}\` (a free item, board pixels)
- \`{op: "update", id: "el_…", text?, color?, size?, x?, y?, w?, h?}\` · \`{op: "move", id, x, y}\` · \`{op: "remove", id}\`
- \`{op: "add_frame", name, elements?}\` · \`{op: "update_frame", frame, rename?, notes?, x?, y?}\` · \`{op: "remove_frame", frame}\`
- \`{op: "update_board", title?, color?}\`
- \`{op: "connect", from: "el_…", to: "el_…", label?, shape?: "curved"|"elbow"|"straight", style?: "arrow"|"both"|"line", dash?, width?}\` (follows both items; curved by default, elbow for tidy flowcharts; \`fromSide\`/\`toSide\` top|right|bottom|left pin an end; an end may be a free board point \`{x, y}\`; \`labels: [{text, at: 0..1}]\` for several labels, \`waypoints: [{x, y}]\` to bend the path; \`connect\` again with its \`id\` (or the same from/to) changes only the fields you send — relabel or re-point without losing bends) · \`{op: "disconnect", id}\`
- \`{op: "comment", on: "el_…", text}\` (your note on an item) · \`{op: "resolve_comment", id: "cm_…"}\`
Ids are readable (\`el_offline_mode\`, made from the words) and come from the \`board\` outline in every result, or artifact action=read on the board; an op may also name an item by its exact words. Re-sending an item with the same words updates it in place — never a duplicate. Nothing you leave out is deleted.

## Hierarchy (optional polish)
1. **Board** — one page, one \`board.color\`. Look: \`font\` editorial|sans|serif|mono, \`radius\`, \`shadow\` hairline|soft|none; omit for the editorial default.
2. **Tweaks** — one accent value shared by frame ids beats three near-identical colors.
3. **Notes** — presenter thinking, timing cues. Never page copy; the renderer omits them.

## Content discipline
- Real copy; no lorem, no "TODO" panels. Empty frames are fine when the user will fill them.
- Hex colors only (\`#rrggbb\`). Link hrefs https only.
- User comments arrive as "Comments on the whiteboard …" with \`[cm_…]\` ids and target ids — apply them with ops on those targets, then \`resolve_comment\` each one you handled.
- Dot-voting results arrive with vote counts per id — build on the top items.

## Anti-patterns
- Re-sending the whole board to change one sticky — use ops
- Hand-placing boxes for a mind map or tree — one \`{mindmap}\` item is laid out without overlaps
- Guessing ids by pattern — copy them from the outline, or name the item by its words
- Style attributes, HTML, or CSS — the renderer emits all markup
- Landing pages or multi-page sites on this tool (those stay on artifact action=create)
- Treating layout \`hints\` as blockers — each ends with the op that fixes it; send it only if it matters
- Recreating the whole board after \`errors\` — the rest is saved; resend only the failed items, fixed, as ops

## Done check
The user can move a frame, recolor, and comment without asking you to rewrite the board, and your next change keeps their edits.`;
