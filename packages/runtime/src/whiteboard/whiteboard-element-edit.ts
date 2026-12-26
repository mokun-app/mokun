/**
 * How a model's element input reads against the board: whether it asks for a
 * removal, which existing element it re-sends, and what patching one yields.
 */

import { isRecord } from "../utils/unknown-record.js";
import { flowSlot } from "./whiteboard-flow-layout.js";
import { elementBoardRect } from "./whiteboard-geometry.js";
import { resolveKindChange } from "./whiteboard-kind-change.js";
import { isBoardOwner, type ElementOwner } from "./whiteboard-owners.js";
import { contentText, expandElementShorthand } from "./whiteboard-shorthand.js";
import {
  elementWords,
  normalizeBox,
  normalizeElement,
  type WhiteboardElement
} from "./whiteboard-spec.js";

type Raw = Record<string, unknown>;

export function wantsRemoval(raw: Raw): boolean {
  return raw.remove === true || raw.delete === true || raw.deleted === true;
}

export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Input without a known id that re-sends an existing element — the same
 * words (any worded kind), or a wordless shape at the same box — updates it
 * instead of duplicating it. So re-sending a whole board to move things is
 * idempotent; only a kind the re-send NAMES changes the matched one
 * (`resolveKindChange`). Each existing element matches once per edit, and
 * never one this edit added.
 */
export function matchElementByContent(
  elements: ReadonlyArray<WhiteboardElement>,
  raw: Raw,
  touched: ReadonlySet<string>
): number {
  const expanded = expandElementShorthand(raw) as Raw;
  const free = (element: WhiteboardElement) => !touched.has(element.id);
  const words = contentText(expanded.content ?? expanded.title)
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (words) {
    const sameWords = (element: WhiteboardElement) =>
      free(element) && elementWords(element).replace(/\s+/g, " ").trim().toLowerCase() === words;
    const sameKind = elements.findIndex(
      (element) => element.kind === expanded.kind && sameWords(element)
    );
    return sameKind >= 0 ? sameKind : elements.findIndex(sameWords);
  }
  if (expanded.kind === "shape" && isRecord(expanded.box)) {
    const box = normalizeBox(expanded.box, { x: 0, y: 0, width: 0, height: 0 });
    return elements.findIndex(
      (element) => free(element) && element.kind === "shape" && same(element.box, box)
    );
  }
  return -1;
}

/**
 * Previous element + the fields the model sent → normalized again. A named
 * other kind converts it (`resolveKindChange`); `note` says what that kind
 * change could not do, `reasons` what the normalizer dropped.
 */
export function patchedElement(
  previous: WhiteboardElement,
  value: Raw,
  index: number
): { next: WhiteboardElement | null; reasons: string[]; note?: string | undefined } {
  const reasons: string[] = [];
  const kindChange = resolveKindChange(previous, value);
  if (typeof kindChange === "object") {
    return { next: normalizeElement(kindChange, index, reasons), reasons };
  }
  const keepsText =
    previous.kind === "text" &&
    value.text === undefined &&
    value.content === undefined &&
    value.bullets === undefined &&
    value.numbered === undefined;
  const expanded = expandElementShorthand({
    kind: previous.kind,
    ...(keepsText ? { content: previous.content } : {}),
    ...value
  }) as Raw;
  const merged: Raw = { ...previous, ...expanded, id: previous.id, kind: previous.kind };
  if ("box" in previous) {
    merged.box = isRecord(expanded.box) ? { ...previous.box, ...expanded.box } : previous.box;
  }
  // A literal value replaces the tweak binding that painted it.
  if ("color" in expanded && !("colorTweak" in expanded)) delete merged.colorTweak;
  if ("fontSize" in expanded && !("sizeTweak" in expanded)) delete merged.sizeTweak;
  if ("fill" in expanded && !("fillTweak" in expanded)) delete merged.fillTweak;
  return { next: normalizeElement(merged, index, reasons), reasons, note: kindChange };
}

/** An element sent to be added, read against what already sits on its owner. */
export function readNewElement(
  owner: ElementOwner,
  value: Raw,
  index: number,
  paper: string
): { element: WhiteboardElement | null; reasons: string[] } {
  const reasons: string[] = [];
  const element = normalizeElement(value, index, reasons, {
    frameWidth: owner.box.width,
    placed: owner.elements,
    paper
  });
  return { element, reasons };
}

/**
 * An element moved without a new position: it keeps its place on the board
 * when freed, and stacks under the target frame's content when moved into one.
 */
export function slotMovedElement(
  from: ElementOwner,
  element: WhiteboardElement,
  target: ElementOwner
): void {
  if (element.kind === "stroke") return;
  const onBoard = elementBoardRect(from, element);
  const slot = isBoardOwner(target)
    ? { x: onBoard.x, y: onBoard.y }
    : flowSlot(target.elements, target.box.width, {
        width: element.box.width,
        height: element.box.height
      });
  element.box = { ...element.box, x: slot.x, y: slot.y };
}
