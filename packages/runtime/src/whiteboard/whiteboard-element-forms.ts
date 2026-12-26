/**
 * The element forms a board accepts, and the message for one that could not
 * be read — the one wording the model is told.
 */

import type { WhiteboardElement } from "./whiteboard-spec-types.js";
import { isRecord } from "../utils/unknown-record.js";

export const WHITEBOARD_ELEMENT_FORMS =
  '{sticky: "Idea", color?: "yellow"} | {text: "…", size?} | {bullets: ["…"]} | {shape: "roundRect", text?} | ' +
  '{points: [{x, y}]} | {table: [["…"]]} | {card: "Title"} | {emoji: "🎉"} | {mindmap: "Topic", children: ["…"]}';

/** How a mind map is sent, and how a node is added to one — the one wording every note uses. */
export const WHITEBOARD_MIND_MAP_FORM =
  '{mindmap:"Topic", children:[{text:"Branch", children:["…"]}]}';
export const WHITEBOARD_MIND_NODE_OP = '{op:"add", parent:"<node>", text}';

/** Every element kind, exhaustive by type: a new kind cannot be forgotten here. */
const ELEMENT_KINDS: Record<WhiteboardElement["kind"], true> = {
  text: true,
  sticky: true,
  shape: true,
  stroke: true,
  image: true,
  table: true,
  card: true,
  emoji: true,
  page: true
};
export const KNOWN_KINDS = Object.keys(ELEMENT_KINDS);
/**
 * Why an element could not be read, phrased as the fix: what arrived (its
 * keys), what went wrong with it, and the form that works. The model gets
 * this instead of a bare "unknown kind".
 */
export function explainUnreadableElement(value: unknown): string {
  if (!isRecord(value)) {
    return `is ${Array.isArray(value) ? "an array" : typeof value}, not an element object — send e.g. {sticky: "Idea"}`;
  }
  const keys = Object.keys(value);
  const got =
    keys.length > 0
      ? `got {${keys.slice(0, 8).join(", ")}${keys.length > 8 ? ", …" : ""}}`
      : "got {}";
  const kind =
    typeof value.kind === "string"
      ? value.kind
      : typeof value.type === "string"
        ? value.type
        : undefined;
  if (kind && !KNOWN_KINDS.includes(kind) && kind !== "note" && kind !== "mindmap") {
    return `${got}: kind "${kind}" is not a whiteboard kind — use one of ${WHITEBOARD_ELEMENT_FORMS}`;
  }
  for (const key of ["sticky", "note", "text"] as const) {
    const field = value[key];
    if (
      field !== undefined &&
      (typeof field !== "string" || !field.trim()) &&
      field !== true &&
      !isRecord(field)
    ) {
      return `${got}: \`${key}\` must hold the words as a string, e.g. {${key}: "Offline mode"}`;
    }
    if (field === true && !(typeof value.text === "string" && value.text.trim())) {
      return `${got}: \`${key}: true\` needs the words in \`text\` — or send {${key === "text" ? "text" : "sticky"}: "Offline mode"}`;
    }
  }
  const worded = ["title", "name", "description", "value", "message"].find(
    (key) => typeof value[key] === "string"
  );
  if (worded)
    return `${got}: put the words in \`text\` (or \`sticky\` for a note), e.g. {sticky: "${String(value[worded]).slice(0, 40)}"}`;
  return `${got}: no content to show — send one of ${WHITEBOARD_ELEMENT_FORMS}`;
}
