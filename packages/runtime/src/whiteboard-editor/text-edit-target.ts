/**
 * What an in-place edit is editing: the kind of field an item (or a
 * connector label, table cell, card, frame name) gets, and its current text.
 */

import { connectorFractionAt, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardSpec,
  type WhiteboardText
} from "../whiteboard/whiteboard-spec-types.js";
import { locate } from "./commands.js";
import { holdsText, type TextHolder } from "./commands-format.js";
import type { Point } from "./hit-test.js";
import type { EditorStore } from "./state.js";

export type TextTarget =
  | { kind: "rich"; id: string }
  | { kind: "frame"; id: string }
  | { kind: "label"; id: string; index: number | undefined; at: number }
  | { kind: "cell"; id: string; row: number; col: number }
  | { kind: "card"; id: string };

export type PlainTarget = Exclude<TextTarget, { kind: "rich" }>;

export interface OpenOptions {
  selectAll?: boolean;
  isNew?: boolean;
  /** Edit this label of a connector. */
  label?: number;
  /** Add a label to a connector where it was double-clicked. */
  labelAt?: Point;
  /** Edit one table cell. */
  cell?: { row: number; col: number };
}

export function storedSize(element: TextHolder): number {
  return element.kind === "shape" ? (element.fontSize ?? 16) : element.fontSize;
}

export function textTargetFor(
  store: EditorStore,
  spec: WhiteboardSpec,
  id: string,
  options: OpenOptions
): TextTarget | undefined {
  const found = locate(spec, id);
  if (found?.element.locked) return undefined;
  if (options.cell && found?.element.kind === "table") return { kind: "cell", id, ...options.cell };
  if (found?.element.kind === "card") return { kind: "card", id };
  if (found && holdsText(found.element)) return { kind: "rich", id };
  if (spec.frames.some((item) => item.id === id)) return { kind: "frame", id };
  const connector = (spec.connectors ?? []).find((item) => item.id === id);
  if (!connector) return undefined;
  if (options.label !== undefined)
    return {
      kind: "label",
      id,
      index: options.label,
      at: connector.labels?.[options.label]?.at ?? 0.5
    };
  // No label index: add one (where double-clicked, else halfway), unless the line is full.
  const full = WHITEBOARD_LIMITS.connectorLabels;
  if ((connector.labels?.length ?? 0) >= full) {
    store.toast(`${full}/${full}`);
    return undefined;
  }
  const layout = options.labelAt ? connectorLayout(spec, connector) : undefined;
  const at = layout && options.labelAt ? connectorFractionAt(layout, options.labelAt) : 0.5;
  return { kind: "label", id, index: undefined, at };
}

/** What the field opens with: the edited text and the size it may grow back to. */
export function editedText(
  spec: WhiteboardSpec,
  id: string,
  target: TextTarget
): { original: string | WhiteboardText; size: number } {
  const found = locate(spec, id);
  let original: string | WhiteboardText = "";
  let size = 13;
  if (target.kind === "rich" && found && holdsText(found.element)) {
    original = found.element.content ?? "";
    size = storedSize(found.element);
  } else if (target.kind === "frame")
    original = spec.frames.find((item) => item.id === id)?.name ?? "";
  else if (target.kind === "label")
    original =
      target.index === undefined
        ? ""
        : ((spec.connectors ?? []).find((item) => item.id === id)?.labels?.[target.index]?.text ??
          "");
  else if (target.kind === "cell" && found?.element.kind === "table") {
    original = found.element.rows[target.row]?.[target.col] ?? "";
    size = found.element.fontSize ?? 14;
  } else if (target.kind === "card" && found?.element.kind === "card") {
    original = found.element.title;
    size = 15;
  }
  return { original, size };
}
