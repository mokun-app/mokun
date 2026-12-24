/**
 * Document operations for the editor: pure `spec → spec` functions. Adds and
 * deletes run through the same edit session the model's ops use
 * (`whiteboard/whiteboard-edit.ts`), so user edits and model edits share one
 * plane — and the result is re-normalized, so the editor can never write a
 * spec the renderer would reject.
 */

import { WhiteboardEditSession } from "../whiteboard/whiteboard-edit.js";
import { elementBoardRect, thinPoints } from "../whiteboard/whiteboard-geometry.js";
import {
  boardOwner,
  elementOwners,
  findOwnedElement,
  withoutCarried,
  type ElementOwner,
  type OwnedElement
} from "../whiteboard/whiteboard-owners.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { WHITEBOARD_LIMITS } from "../whiteboard/whiteboard-spec-types.js";
import type {
  WhiteboardConnector,
  WhiteboardElement,
  WhiteboardFrame,
  WhiteboardShapeKind,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { uid } from "./dom.js";
import { copyElement } from "./element-copy.js";
import { frameAt, type Point } from "./hit-test.js";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function finalize(spec: WhiteboardSpec): WhiteboardSpec {
  return normalizeWhiteboardSpec(spec).spec;
}

/** The edit session of a user's own change: nothing the person adds is refused for a budget. */
export function editorSession(input: WhiteboardSpec): WhiteboardEditSession {
  return new WhiteboardEditSession(input, { budgeted: false });
}

/** Element by id with its owner — a frame, or the board for a free item. */
export function locate(spec: WhiteboardSpec, id: string): OwnedElement | undefined {
  return findOwnedElement(spec, id);
}

/** Frame under a board point, else the board itself (Miro: frames are optional). */
export function ownerAt(spec: WhiteboardSpec, point: Point): ElementOwner {
  return frameAt(spec, point) ?? boardOwner(spec, true);
}

// MARK: move / resize

/**
 * Move frames, elements, and connectors' free ends (and their bends, once
 * every end travels — see shiftConnectors) by a board delta. A frame
 * carries its elements (and its board-space strokes); an element joins the
 * frame it is dropped on, and one dropped outside every frame becomes a free
 * board item (Miro).
 */
export function moveItems(
  input: WhiteboardSpec,
  ids: string[],
  dx: number,
  dy: number
): WhiteboardSpec {
  if (dx === 0 && dy === 0) return input;
  const movesSomething =
    movingTargets(input, ids).size > 0 ||
    (input.connectors ?? []).some(
      (connector) => ids.includes(connector.id) && (connector.fromPoint || connector.toPoint)
    );
  if (!movesSomething) return input;
  const spec = structuredClone(input);
  const frameIds = new Set(
    spec.frames.filter((frame) => ids.includes(frame.id) && !frame.locked).map((frame) => frame.id)
  );
  for (const frame of spec.frames) {
    if (!frameIds.has(frame.id)) continue;
    frame.box = { ...frame.box, x: frame.box.x + dx, y: frame.box.y + dy };
    for (const element of frame.elements) {
      if (element.kind === "stroke")
        element.points = element.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  }
  const connectors = shiftConnectors(spec, ids, dx, dy);
  if (connectors) spec.connectors = connectors;
  for (const id of ids) {
    const found = locate(spec, id);
    if (!found || frameIds.has(found.owner.id) || found.element.locked) continue;
    const { owner, element } = found;
    if (element.kind === "stroke")
      element.points = element.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    else element.box = { ...element.box, x: element.box.x + dx, y: element.box.y + dy };
    const rect = elementBoardRect(owner, element);
    const target = ownerAt(spec, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
    if (target.id === owner.id) continue;
    owner.elements.splice(owner.elements.indexOf(element), 1);
    if (element.kind !== "stroke")
      element.box = { ...element.box, x: rect.x - target.box.x, y: rect.y - target.box.y };
    target.elements.push(element);
  }
  return finalize(spec);
}

/** Frames and elements a move of `ids` really shifts: unlocked ones, and every item a moved frame carries. */
export function movingTargets(spec: WhiteboardSpec, ids: ReadonlyArray<string>): Set<string> {
  const out = new Set<string>();
  for (const frame of spec.frames) {
    if (!ids.includes(frame.id) || frame.locked) continue;
    out.add(frame.id);
    for (const element of frame.elements) out.add(element.id);
  }
  for (const id of ids) {
    const found = locate(spec, id);
    if (found && !found.element.locked) out.add(id);
  }
  return out;
}

/**
 * Connectors after a move of `ids` by (dx, dy): a moved line's free ends
 * shift, and its bend points shift once every end moves (a line whose ends
 * all travel keeps its shape; one that stays anchored keeps its bends).
 */
export function shiftConnectors(
  spec: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  dx: number,
  dy: number
): WhiteboardConnector[] | undefined {
  if (!spec.connectors) return undefined;
  const moving = movingTargets(spec, ids);
  const shift = (point: { x: number; y: number }) => ({ x: point.x + dx, y: point.y + dy });
  return spec.connectors.map((connector) => {
    const selected = ids.includes(connector.id);
    const fromMoves = connector.from !== undefined ? moving.has(connector.from) : selected;
    const toMoves = connector.to !== undefined ? moving.has(connector.to) : selected;
    const bends = Boolean(connector.waypoints) && fromMoves && toMoves;
    const free = selected && Boolean(connector.fromPoint || connector.toPoint);
    if (!bends && !free) return connector;
    const next = { ...connector };
    if (selected && next.fromPoint) next.fromPoint = shift(next.fromPoint);
    if (selected && next.toPoint) next.toPoint = shift(next.toPoint);
    if (bends) next.waypoints = next.waypoints!.map(shift);
    return next;
  });
}

/** New board-space box for one element or frame. */
export function resizeItem(input: WhiteboardSpec, id: string, board: Box): WhiteboardSpec {
  const spec = structuredClone(input);
  const box = { ...board, width: Math.max(8, board.width), height: Math.max(8, board.height) };
  const frame = spec.frames.find((item) => item.id === id);
  if (frame) {
    if (frame.locked) return input;
    frame.box = box;
    return finalize(spec);
  }
  const found = locate(spec, id);
  if (!found || found.element.kind === "stroke" || found.element.locked) return input;
  found.element.box = {
    x: box.x - found.owner.box.x,
    y: box.y - found.owner.box.y,
    width: box.width,
    height: box.height
  };
  return finalize(spec);
}

// MARK: insert

export type InsertKind =
  "text" | "sticky" | "shape" | "frame" | "image" | "table" | "card" | "emoji";

export interface InsertRequest {
  kind: InsertKind;
  /** Board point (click) or board rect (drag). */
  at: Point;
  size?: { width: number; height: number } | undefined;
  shape?: WhiteboardShapeKind;
  color?: string;
  text?: string;
  src?: string;
  alt?: string;
}

const DEFAULT_SIZES: Record<Exclude<InsertKind, "frame">, { width: number; height: number }> = {
  text: { width: 260, height: 40 },
  sticky: { width: 200, height: 200 },
  shape: { width: 200, height: 140 },
  image: { width: 320, height: 220 },
  table: { width: 480, height: 132 },
  card: { width: 280, height: 132 },
  emoji: { width: 96, height: 96 }
};

/** Insert at a board point: into the frame there, else as a free board item. */
export function insertItem(
  input: WhiteboardSpec,
  request: InsertRequest
): { spec: WhiteboardSpec; id: string } {
  const session = editorSession(input);
  if (request.kind === "frame") {
    const size = request.size ?? { width: 720, height: 480 };
    const id = uid("frame");
    session.addFrame({ id, x: request.at.x, y: request.at.y, w: size.width, h: size.height });
    return { spec: finalize(session.spec), id };
  }
  const size =
    request.size ??
    (request.kind === "shape" && request.shape === "line"
      ? { width: 200, height: 8 }
      : DEFAULT_SIZES[request.kind]);
  const frame = ownerAt(session.spec, {
    x: request.at.x + size.width / 2,
    y: request.at.y + size.height / 2
  });
  const id = uid("el");
  const base = {
    id,
    x: request.at.x - frame.box.x,
    y: request.at.y - frame.box.y,
    w: size.width,
    h: size.height
  };
  const raw: Record<string, unknown> =
    request.kind === "text"
      ? { ...base, kind: "text", content: request.text ?? "", fontSize: 18 }
      : request.kind === "sticky"
        ? {
            ...base,
            kind: "sticky",
            content: request.text ?? "",
            color: request.color ?? "#fef3bd"
          }
        : request.kind === "image"
          ? {
              ...base,
              kind: "image",
              src: request.src ?? "",
              ...(request.alt ? { alt: request.alt } : {})
            }
          : request.kind === "table"
            ? {
                ...base,
                kind: "table",
                rows: [
                  ["", "", ""],
                  ["", "", ""],
                  ["", "", ""]
                ],
                header: true
              }
            : request.kind === "card"
              ? {
                  ...base,
                  kind: "card",
                  title: request.text ?? "",
                  color: request.color && request.color !== "#ffffff" ? request.color : "#2f6fde"
                }
              : request.kind === "emoji"
                ? { ...base, kind: "emoji", emoji: request.text ?? "👍" }
                : {
                    ...base,
                    kind: "shape",
                    shape: request.shape ?? "roundRect",
                    fill: request.shape === "line" ? "#ffffff" : (request.color ?? "#ffffff"),
                    stroke: "#2b2622",
                    strokeWidth: 2,
                    ...(request.shape === "roundRect" ? { radius: 16 } : {})
                  };
  session.addElement(frame, raw);
  return { spec: finalize(session.spec), id };
}

/** Pen stroke in board points, owned by the frame under its first point (else the board). */
export function insertStroke(
  input: WhiteboardSpec,
  points: Point[],
  color: string,
  width = 3,
  highlight = false
): { spec: WhiteboardSpec; id: string } {
  const session = editorSession(input);
  const frame = ownerAt(session.spec, points[0] ?? { x: 0, y: 0 });
  const id = uid("el");
  session.addElement(frame, {
    id,
    kind: "stroke",
    points: thinPoints(points, WHITEBOARD_LIMITS.strokePoints),
    color,
    width,
    ...(highlight ? { highlight: true } : {})
  });
  return { spec: finalize(session.spec), id };
}

// MARK: delete / duplicate / order

export function deleteItems(input: WhiteboardSpec, ids: string[]): WhiteboardSpec {
  const session = editorSession(input);
  for (const id of ids) {
    const frame = session.spec.frames.find((item) => item.id === id);
    const owned = session.findElement(id);
    if (frame?.locked || (owned && owned.owner.elements[owned.index]?.locked)) continue;
    if (frame) {
      session.removeFrame(frame);
      continue;
    }
    const found = session.findElement(id);
    if (found) {
      session.removeElementAt(found.owner, found.index);
      continue;
    }
    session.spec.connectors = (session.spec.connectors ?? []).filter(
      (connector) => connector.id !== id
    );
  }
  return finalize(session.spec);
}

/** A copy with a fresh id (recorded in `ids`); its group maps to a fresh group too. */
function reId(
  element: WhiteboardElement,
  offset: number,
  ids: Map<string, string>
): WhiteboardElement {
  const copy = copyElement(element, ids);
  if (copy.kind === "stroke")
    copy.points = copy.points.map((p) => ({ x: p.x + offset, y: p.y + offset }));
  else copy.box = { ...copy.box, x: copy.box.x + offset, y: copy.box.y + offset };
  return copy;
}

/**
 * Copies next to the originals; returns the new ids (to select) and the
 * old → new id map (connectors between copies follow, see duplicateWithConnectors).
 */
export function duplicateItems(
  input: WhiteboardSpec,
  ids: string[]
): {
  spec: WhiteboardSpec;
  ids: string[];
  idMap: Map<string, string>;
  offset: { dx: number; dy: number };
} {
  const spec = structuredClone(input);
  const created: string[] = [];
  const idMap = new Map<string, string>();
  let offset = { dx: 24, dy: 24 };
  // A selected frame already copies its items.
  for (const id of withoutCarried(input, ids)) {
    const frameIndex = spec.frames.findIndex((frame) => frame.id === id);
    if (frameIndex >= 0) {
      const source = spec.frames[frameIndex]!;
      const shift = source.box.width + 60;
      const copy: WhiteboardFrame = {
        ...structuredClone(source),
        id: uid("frame"),
        name: `${source.name} copy`,
        box: { ...source.box, x: source.box.x + shift },
        elements: source.elements.map((element) => {
          const next = reId(element, 0, idMap);
          if (next.kind === "stroke")
            next.points = next.points.map((p) => ({ x: p.x + shift, y: p.y }));
          return next;
        })
      };
      spec.frames.splice(frameIndex + 1, 0, copy);
      idMap.set(source.id, copy.id);
      offset = { dx: shift, dy: 0 };
      created.push(copy.id);
      continue;
    }
    const found = locate(spec, id);
    if (!found) continue;
    const copy = reId(found.element, 24, idMap);
    found.owner.elements.splice(found.index + 1, 0, copy);
    created.push(copy.id);
  }
  return { spec: finalize(spec), ids: created, idMap, offset };
}

export function reorderItems(
  input: WhiteboardSpec,
  ids: string[],
  toFront: boolean
): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const owner of elementOwners(spec)) {
    const moving = owner.elements.filter((element) => ids.includes(element.id));
    if (moving.length === 0) continue;
    const rest = owner.elements.filter((element) => !ids.includes(element.id));
    owner.elements.splice(
      0,
      owner.elements.length,
      ...(toFront ? [...rest, ...moving] : [...moving, ...rest])
    );
  }
  return finalize(spec);
}
