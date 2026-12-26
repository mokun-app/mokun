/**
 * How the model names an item on a board: its id, else a frame's name
 * (case-insensitive), else an element's words. ONE resolver for every path
 * that takes a reference — board create (connectors in the spec), the
 * full-spec merge, and ops — so a connector that attaches on edit also
 * attaches on create, and `{op:"move", id:"Chatbots"}` finds the note the
 * outline lists as `el_chatbots`. Browser-safe.
 */

import { elementWords, idSlug } from "./whiteboard-spec-elements.js";
import type {
  WhiteboardElement,
  WhiteboardFrame,
  WhiteboardSpec
} from "./whiteboard-spec-types.js";

/** The parts of a board a reference can name (a whole spec, or one being built). */
export interface BoardItems {
  frames: ReadonlyArray<WhiteboardFrame>;
  elements?: ReadonlyArray<WhiteboardElement>;
}

function refKey(ref: unknown): string | undefined {
  return typeof ref === "string" && ref.trim() ? ref.trim() : undefined;
}

/** Frame by id, else by name (case-insensitive) — models often say the name. */
export function findFrameRef<F extends WhiteboardFrame>(
  frames: ReadonlyArray<F>,
  ref: unknown
): F | undefined {
  const key = refKey(ref);
  if (!key) return undefined;
  const lower = key.toLowerCase();
  return (
    frames.find((frame) => frame.id === key) ??
    frames.find((frame) => frame.name.toLowerCase() === lower)
  );
}

function* boardElements(board: BoardItems): Generator<WhiteboardElement> {
  for (const frame of board.frames) yield* frame.elements;
  yield* board.elements ?? [];
}

/** Every frame and element id on the board. */
export function boardItemIds(board: BoardItems): Set<string> {
  const ids = new Set<string>(board.frames.map((frame) => frame.id));
  for (const element of boardElements(board)) ids.add(element.id);
  return ids;
}

/** Text with whitespace runs collapsed, trimmed and lower-cased. */
export function looseWords(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** An element reference resolved: one id, or the ids it could mean. */
export interface ElementRefMatch {
  id?: string;
  ambiguous?: string[];
}

/**
 * Element by id, else by its words (exact, then ignoring case and spacing),
 * else by the readable id its words make (`el_chatbots_assistenten`) — the
 * id a model rebuilds from the text it sees. Several matches: `ambiguous`.
 */
export function resolveElementRef(board: BoardItems, ref: unknown): ElementRefMatch {
  const key = refKey(ref);
  if (!key) return {};
  const elements = [...boardElements(board)];
  if (elements.some((element) => element.id === key)) return { id: key };
  const loose = looseWords(key);
  const tiers: Array<(element: WhiteboardElement) => boolean> = [
    (element) => elementWords(element).trim() === key,
    (element) => looseWords(elementWords(element)) === loose,
    (element) => {
      const slug = idSlug(elementWords(element));
      return slug !== "" && (key === `el_${slug}` || key === slug);
    }
  ];
  for (const tier of tiers) {
    const ids = elements
      .filter((element) => element.kind !== "stroke" && tier(element))
      .map((element) => element.id);
    if (ids.length === 1) return { id: ids[0]! };
    if (ids.length > 1) return { ambiguous: ids };
  }
  return {};
}

/** Resolver bound to one board state: id, else frame name, else an element's words. */
export function boardRefResolver(board: BoardItems): (ref: unknown) => string | undefined {
  let ids: Set<string> | undefined;
  return (ref) => {
    const key = refKey(ref);
    if (!key) return undefined;
    ids ??= boardItemIds(board);
    if (ids.has(key)) return key;
    const frame = findFrameRef(board.frames, key);
    if (frame) return frame.id;
    const match = resolveElementRef(board, key);
    return match.id ?? match.ambiguous?.[0];
  };
}

/** Connectors, pins, votes, and reactions never point at something that is gone. */
export function dropReferences(spec: WhiteboardSpec, ids: ReadonlySet<string>): void {
  if (spec.connectors) {
    spec.connectors = spec.connectors.filter(
      (item) =>
        !(item.from !== undefined && ids.has(item.from)) &&
        !(item.to !== undefined && ids.has(item.to))
    );
  }
  if (spec.comments) {
    spec.comments = spec.comments.filter(
      (item) =>
        !(item.anchor.elementId && ids.has(item.anchor.elementId)) &&
        !(!item.anchor.elementId && item.anchor.frameId && ids.has(item.anchor.frameId))
    );
  }
  if (spec.reactions) {
    for (const id of ids) delete spec.reactions[id];
  }
  if (spec.votes) {
    for (const id of ids) delete spec.votes[id];
  }
}
