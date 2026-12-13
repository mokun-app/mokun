/**
 * An edit that names another kind for an existing element —
 * `{op:"update", id, kind:"sticky"}`, `{sticky: true}`, or a re-send under
 * another kind key. Text, notes, cards and plain shapes trade places: id,
 * position, words, rotation/group/lock stay, and the color is repainted in
 * the new role (green ink → green paper). Everything else keeps its kind and
 * says so. A kind only guessed from the words (`{text: "…"}`) never changes
 * one, so re-sending a board stays idempotent. Browser-safe.
 */

import { isRecord } from "../utils/unknown-record.js";
import { contentText, expandElementShorthand, namedElementKind } from "./whiteboard-shorthand.js";
import {
  whiteboardColorName,
  type WhiteboardElement,
  type WhiteboardText
} from "./whiteboard-spec-types.js";

import { truncate } from "../utils/text-utils.js";
type Raw = Record<string, unknown>;

/** Kinds that hold words and trade places on a kind change. */
const WORDED_KINDS = new Set(["text", "sticky", "card", "shape"]);

/** Kinds whose color is paper (a fill) rather than ink (letters). */
const PAPER_KINDS = new Set(["sticky", "shape"]);

function kindLabel(element: WhiteboardElement): string {
  return element.kind === "shape" && element.mind ? "mind-map node" : element.kind;
}

function wordsOf(element: WhiteboardElement): string | WhiteboardText {
  switch (element.kind) {
    case "text":
    case "sticky":
      return element.content;
    case "shape":
      return element.content ?? "";
    case "card":
      return element.text ? `${element.title}\n${element.text}` : element.title;
    default:
      return "";
  }
}

function storedColor(element: WhiteboardElement): string | undefined {
  if (element.kind === "shape") return element.fill;
  return "color" in element && typeof element.color === "string" ? element.color : undefined;
}

/** The previous color in the new kind's role: a palette color by name, a hex only when the role stays. */
function carriedColor(previous: WhiteboardElement, kind: string): string | undefined {
  const hex = storedColor(previous);
  if (!hex) return undefined;
  const name = whiteboardColorName(hex);
  if (name) return name;
  return PAPER_KINDS.has(previous.kind) === PAPER_KINDS.has(kind) ? hex : undefined;
}

/**
 * What the edit `value` asks of `previous`'s kind: undefined = nothing (patch
 * as usual), a raw element = convert to it (normalize it in place), a string
 * = the kind stays, and this note says why.
 */
export function resolveKindChange(
  previous: WhiteboardElement,
  value: Raw
): Raw | string | undefined {
  const asked = namedElementKind(value);
  if (!asked || asked === previous.kind) return undefined;
  const mind = previous.kind === "shape" && previous.mind === true;
  if (!WORDED_KINDS.has(previous.kind) || mind || !WORDED_KINDS.has(asked)) {
    return (
      `element "${previous.id}" stays a ${kindLabel(previous)} (asked: ${asked}): only text, sticky, card and shape change kind — ` +
      `for another kind, {op:"remove", id} it and {op:"add"} a new one`
    );
  }
  const sent = expandElementShorthand(value) as Raw;
  const words = wordsOf(previous);
  const raw: Raw = { ...sent, id: previous.id, kind: asked };
  if (asked === "card") {
    // A card's words are its title: `text` sent with the change names it, like on an add.
    const title =
      sent.title ?? (typeof sent.text === "string" ? sent.text : undefined) ?? sent.content;
    raw.title = typeof title === "string" ? title : truncate(contentText(words), 300, "");
    if (title === sent.text) delete raw.text;
  } else if (sent.content === undefined) {
    raw.content = words;
  }
  if ("box" in previous)
    raw.box = { x: previous.box.x, y: previous.box.y, ...(isRecord(sent.box) ? sent.box : {}) };
  const color = carriedColor(previous, asked);
  if (color && sent.color === undefined && sent.fill === undefined) raw.color = color;
  const kept: Raw = { ...previous };
  for (const key of ["rotation", "group", "locked", "font", "align"]) {
    if (sent[key] === undefined && kept[key] !== undefined) raw[key] = kept[key];
  }
  return raw;
}
