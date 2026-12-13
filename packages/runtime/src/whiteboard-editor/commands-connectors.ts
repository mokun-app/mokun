/**
 * Connector document operations: connect, re-attach an end, label, and
 * Miro's one-click creation from a side dot (connect to the neighbor on that
 * side, else a blank connected copy). An end is an item id — it follows the
 * item — or a free board point (Miro's standalone line end). Pure
 * `spec → spec`, re-normalized.
 */

import {
  connectorLabelPoint,
  connectorLayout,
  type ConnectorSide
} from "../tools/whiteboard-connector-route.js";
import { WhiteboardEditSession } from "../tools/whiteboard-edit.js";
import { elementBoardRect, type Rect } from "../tools/whiteboard-geometry.js";
import { ownedElements } from "../tools/whiteboard-owners.js";
import type {
  WhiteboardConnector,
  WhiteboardElement,
  WhiteboardPoint,
  WhiteboardSpec
} from "../tools/whiteboard-spec-types.js";
import { duplicateItems, finalize, locate, ownerAt } from "./commands.js";
import { uid } from "./dom.js";

/** A connector end: an element/frame id, or a free point on the board. */
export type EndRef = string | WhiteboardPoint;

export interface ConnectorEnds {
  fromSide?: ConnectorSide | undefined;
  toSide?: ConnectorSide | undefined;
}

const KEYS = {
  from: { id: "from", point: "fromPoint", side: "fromSide" },
  to: { id: "to", point: "toPoint", side: "toSide" }
} as const;

/** Set one end: an id (optionally pinned to a side) or a free point (never pinned). */
function setEnd(
  connector: WhiteboardConnector,
  end: "from" | "to",
  ref: EndRef,
  side: ConnectorSide | undefined
): void {
  const keys = KEYS[end];
  delete connector[keys.id];
  delete connector[keys.point];
  delete connector[keys.side];
  if (typeof ref === "string") {
    connector[keys.id] = ref;
    if (side) connector[keys.side] = side;
  } else {
    connector[keys.point] = { x: Math.round(ref.x * 100) / 100, y: Math.round(ref.y * 100) / 100 };
  }
}

/** Two attached ends on the same item, or a pair another connector already joins. */
function refused(spec: WhiteboardSpec, connector: WhiteboardConnector): boolean {
  if (connector.from === undefined || connector.to === undefined) return false;
  if (connector.from === connector.to) return true;
  return (spec.connectors ?? []).some(
    (item) => item.id !== connector.id && item.from === connector.from && item.to === connector.to
  );
}

export function connect(
  input: WhiteboardSpec,
  from: EndRef,
  to: EndRef,
  ends: ConnectorEnds = {}
): { spec: WhiteboardSpec; id: string | undefined } {
  const existing =
    typeof from === "string" && typeof to === "string"
      ? (input.connectors ?? []).find((item) => item.from === from && item.to === to)
      : undefined;
  if (existing?.derived) {
    // Drawing over a derived flow takes it over.
    const { derived: _derived, ...owned } = existing;
    const connectors = (input.connectors ?? []).map((item) => (item === existing ? owned : item));
    return { spec: { ...input, connectors }, id: existing.id };
  }
  if (existing) return { spec: input, id: existing.id };
  const connector: WhiteboardConnector = { id: uid("cn"), color: "#5f6b7a", style: "arrow" };
  setEnd(connector, "from", from, ends.fromSide);
  setEnd(connector, "to", to, ends.toSide);
  if (refused(input, connector)) return { spec: input, id: undefined };
  const spec = finalize({ ...input, connectors: [...(input.connectors ?? []), connector] });
  return {
    spec,
    id: spec.connectors?.some((item) => item.id === connector.id) ? connector.id : undefined
  };
}

/** Move one end: onto another item (dragging its end handle there) or to a free point. */
export function rewireConnector(
  input: WhiteboardSpec,
  id: string,
  end: "from" | "to",
  target: EndRef,
  side: ConnectorSide | undefined
): WhiteboardSpec {
  const connector = (input.connectors ?? []).find((item) => item.id === id);
  if (!connector) return input;
  const next = structuredClone(connector);
  delete next.derived;
  if (end === "from") delete next.anchor;
  setEnd(next, end, target, side);
  if (refused(input, next)) return input;
  return finalize({
    ...input,
    connectors: (input.connectors ?? []).map((item) => (item.id === id ? next : item))
  });
}

/** Blank sibling of `source`: same kind, size, and paint, no text. Lines, strokes, and pictures get a sticky. */
function siblingElement(source: WhiteboardElement, id: string, box: Rect): Record<string, unknown> {
  const base = { id, x: box.x, y: box.y, w: box.width, h: box.height };
  switch (source.kind) {
    case "sticky":
      return {
        ...base,
        kind: "sticky",
        content: "",
        color: source.color,
        fontSize: source.fontSize
      };
    case "text":
      return {
        ...base,
        kind: "text",
        content: "",
        fontSize: source.fontSize,
        color: source.color,
        ...(source.font ? { font: source.font } : {}),
        ...(source.align ? { align: source.align } : {})
      };
    case "shape":
      if (source.shape !== "line") {
        return {
          ...base,
          kind: "shape",
          shape: source.shape,
          fill: source.fill,
          stroke: source.stroke,
          strokeWidth: source.strokeWidth,
          ...(source.radius !== undefined ? { radius: source.radius } : {})
        };
      }
      return { ...base, kind: "sticky", content: "", color: "#fef3bd" };
    default:
      return { ...base, kind: "sticky", content: "", color: "#fef3bd" };
  }
}

function siblingSize(source: WhiteboardElement, rect: Rect): { width: number; height: number } {
  const copiesBox =
    source.kind === "sticky" ||
    source.kind === "text" ||
    (source.kind === "shape" && source.shape !== "line");
  return copiesBox ? { width: rect.width, height: rect.height } : { width: 200, height: 200 };
}

function overlapsAny(spec: WhiteboardSpec, rect: Rect): boolean {
  return ownedElements(spec, { visibleOnly: true }).some(({ owner, element }) => {
    if (element.kind === "stroke") return false;
    const box = elementBoardRect(owner, element);
    return (
      box.x < rect.x + rect.width &&
      box.x + box.width > rect.x &&
      box.y < rect.y + rect.height &&
      box.y + box.height > rect.y
    );
  });
}

// Gap between a source box and the box a quick connector creates beside it.
// @provenance design
const QUICK_GAP = 80;

/** Next to `source` on `side`; slides along that side past items already there. */
function quickSpot(
  spec: WhiteboardSpec,
  source: Rect,
  size: { width: number; height: number },
  side: ConnectorSide
): Rect {
  const horizontal = side === "left" || side === "right";
  const x =
    side === "right"
      ? source.x + source.width + QUICK_GAP
      : side === "left"
        ? source.x - QUICK_GAP - size.width
        : source.x + (source.width - size.width) / 2;
  const y =
    side === "bottom"
      ? source.y + source.height + QUICK_GAP
      : side === "top"
        ? source.y - QUICK_GAP - size.height
        : source.y + (source.height - size.height) / 2;
  const step = horizontal ? { x: 0, y: size.height + 24 } : { x: size.width + 24, y: 0 };
  for (const k of [0, 1, -1, 2, -2, 3, -3]) {
    const rect = { x: x + step.x * k, y: y + step.y * k, width: size.width, height: size.height };
    if (!overlapsAny(spec, rect)) return rect;
  }
  return { x, y, width: size.width, height: size.height };
}

/** Items a connector already joins to `id`, either way. */
function linkedTo(spec: WhiteboardSpec, id: string): Set<string> {
  const out = new Set<string>();
  for (const connector of spec.connectors ?? []) {
    if (connector.from === id && connector.to !== undefined) out.add(connector.to);
    if (connector.to === id && connector.from !== undefined) out.add(connector.from);
  }
  return out;
}

/**
 * The item a side dot points at: nearest on that side, within reach, roughly
 * in line (its center inside a 45° cone), and not yet joined to the source.
 * Miro connects to it instead of creating a copy; once joined, the next click
 * on that dot adds another copy.
 */
function neighborOnSide(
  spec: WhiteboardSpec,
  fromId: string,
  source: Rect,
  side: ConnectorSide
): string | undefined {
  const joined = linkedTo(spec, fromId);
  const horizontal = side === "left" || side === "right";
  const reach = Math.max(400, (horizontal ? source.width : source.height) * 2.5);
  const cx = source.x + source.width / 2;
  const cy = source.y + source.height / 2;
  let best: { id: string; gap: number } | undefined;
  for (const { owner, element } of ownedElements(spec, { visibleOnly: true })) {
    if (
      element.id === fromId ||
      joined.has(element.id) ||
      element.kind === "stroke" ||
      (element.kind === "shape" && element.shape === "line")
    )
      continue;
    const rect = elementBoardRect(owner, element);
    const gap =
      side === "right"
        ? rect.x - (source.x + source.width)
        : side === "left"
          ? source.x - (rect.x + rect.width)
          : side === "bottom"
            ? rect.y - (source.y + source.height)
            : source.y - (rect.y + rect.height);
    const along = horizontal
      ? Math.abs(rect.x + rect.width / 2 - cx)
      : Math.abs(rect.y + rect.height / 2 - cy);
    const across = horizontal
      ? Math.abs(rect.y + rect.height / 2 - cy)
      : Math.abs(rect.x + rect.width / 2 - cx);
    if (gap < 0 || gap > reach || across > along) continue;
    if (!best || gap < best.gap) best = { id: element.id, gap };
  }
  return best?.id;
}

/** What a click on a side dot will do — the overlay previews it on hover. */
export type QuickPlan =
  | { kind: "connect"; targetId: string }
  | { kind: "create"; rect: Rect; source: WhiteboardElement };

export function planQuickConnect(
  spec: WhiteboardSpec,
  fromId: string,
  side: ConnectorSide
): QuickPlan | undefined {
  const found = locate(spec, fromId);
  if (!found || found.element.kind === "stroke") return undefined;
  const source = elementBoardRect(found.owner, found.element);
  const neighbor = neighborOnSide(spec, fromId, source, side);
  if (neighbor) return { kind: "connect", targetId: neighbor };
  return {
    kind: "create",
    rect: quickSpot(spec, source, siblingSize(found.element, source), side),
    source: found.element
  };
}

/**
 * Miro's one-click creation from a side dot: an arrow to the neighbor on that
 * side, else a blank copy there (in the frame under it, else free) joined by
 * an arrow. One document change, so one undo step.
 */
export function quickConnect(
  input: WhiteboardSpec,
  fromId: string,
  side: ConnectorSide
): {
  spec: WhiteboardSpec;
  id: string | undefined;
  connectorId: string | undefined;
  created: boolean;
} {
  const plan = planQuickConnect(input, fromId, side);
  if (!plan) return { spec: input, id: undefined, connectorId: undefined, created: false };
  if (plan.kind === "connect") {
    const linked = connect(input, fromId, plan.targetId);
    return { spec: linked.spec, id: plan.targetId, connectorId: linked.id, created: false };
  }
  return { ...addConnectedCopy(input, fromId, plan.source, plan.rect), created: true };
}

/**
 * A blank copy of `source` in `rect` (board pixels; in the frame under it,
 * else free) joined from `fromId` by an arrow — one document change.
 */
function addConnectedCopy(
  input: WhiteboardSpec,
  fromId: string,
  source: WhiteboardElement,
  rect: Rect,
  ends: ConnectorEnds = {}
): { spec: WhiteboardSpec; id: string | undefined; connectorId: string | undefined } {
  const session = new WhiteboardEditSession(input);
  const owner = ownerAt(session.spec, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  const id = uid("el");
  const element = session.addElement(
    owner,
    siblingElement(source, id, { ...rect, x: rect.x - owner.box.x, y: rect.y - owner.box.y })
  );
  if (!element) return { spec: input, id: undefined, connectorId: undefined };
  const linked = connect(finalize(session.spec), fromId, element.id, ends);
  return linked.id
    ? { spec: linked.spec, id: element.id, connectorId: linked.id }
    : { spec: input, id: undefined, connectorId: undefined };
}

/**
 * Miro: an arrow dragged from a side dot and dropped on empty board ends in
 * a blank connected copy of the source, centered where it lands.
 */
export function connectCopyAt(
  input: WhiteboardSpec,
  fromId: string,
  at: WhiteboardPoint,
  ends: ConnectorEnds = {}
): { spec: WhiteboardSpec; id: string | undefined; connectorId: string | undefined } {
  const found = locate(input, fromId);
  if (!found || found.element.kind === "stroke")
    return { spec: input, id: undefined, connectorId: undefined };
  const size = siblingSize(found.element, elementBoardRect(found.owner, found.element));
  const rect = { x: at.x - size.width / 2, y: at.y - size.height / 2, ...size };
  return addConnectedCopy(input, fromId, found.element, rect, ends);
}

function patchConnector(
  input: WhiteboardSpec,
  id: string,
  patch: (connector: WhiteboardConnector) => void
): WhiteboardSpec {
  const connectors = input.connectors ?? [];
  if (!connectors.some((item) => item.id === id)) return input;
  return finalize({
    ...input,
    connectors: connectors.map((item) => {
      if (item.id !== id) return item;
      const next = structuredClone(item);
      patch(next);
      delete next.derived;
      return next;
    })
  });
}

/**
 * Set one label's text; `index` undefined adds a new label at `at` (Miro:
 * double-click the line). An empty text removes the label.
 */
export function setConnectorLabel(
  input: WhiteboardSpec,
  id: string,
  text: string,
  index?: number,
  at = 0.5
): WhiteboardSpec {
  return patchConnector(input, id, (connector) => {
    const labels = [...(connector.labels ?? [])];
    const value = text.trim();
    if (index === undefined) {
      if (value) labels.push({ text: value, at });
    } else if (value) {
      labels[index] = { text: value, at: labels[index]?.at ?? at };
    } else {
      labels.splice(index, 1);
    }
    if (labels.length > 0) connector.labels = labels;
    else delete connector.labels;
  });
}

/** Slide a label along its line (0 = from, 1 = to). */
export function moveConnectorLabel(
  input: WhiteboardSpec,
  id: string,
  index: number,
  at: number
): WhiteboardSpec {
  return patchConnector(input, id, (connector) => {
    const label = connector.labels?.[index];
    if (label) label.at = Math.max(0, Math.min(1, at));
  });
}

/** Replace a connector's bend points (an empty list resets the path). */
export function setWaypoints(
  input: WhiteboardSpec,
  id: string,
  waypoints: WhiteboardPoint[]
): WhiteboardSpec {
  return patchConnector(input, id, (connector) => {
    if (waypoints.length > 0)
      connector.waypoints = waypoints.map((point) => ({
        x: Math.round(point.x * 100) / 100,
        y: Math.round(point.y * 100) / 100
      }));
    else delete connector.waypoints;
  });
}

/**
 * Miro's "Insert shape" on a line: a shape at the line's middle splits it in
 * two — the first half keeps the start (and its arrowhead style), the second
 * half continues to the old end. Labels stay on the first half.
 */
export function insertShapeOnConnector(
  input: WhiteboardSpec,
  id: string
): { spec: WhiteboardSpec; id: string | undefined } {
  const connector = (input.connectors ?? []).find((item) => item.id === id);
  const layout = connector ? connectorLayout(input, connector) : undefined;
  if (!connector || !layout) return { spec: input, id: undefined };
  const middle = connectorLabelPoint(layout, 0.5);
  const size = { width: 160, height: 90 };
  const session = new WhiteboardEditSession(input);
  const owner = ownerAt(session.spec, middle);
  const shapeId = uid("el");
  session.addElement(owner, {
    id: shapeId,
    kind: "shape",
    shape: "roundRect",
    fill: "#ffffff",
    stroke: "#2b2622",
    strokeWidth: 2,
    radius: 16,
    x: middle.x - size.width / 2 - owner.box.x,
    y: middle.y - size.height / 2 - owner.box.y,
    w: size.width,
    h: size.height
  });
  const first: WhiteboardConnector = {
    ...structuredClone(connector),
    style: connector.style === "both" ? "both" : "line"
  };
  setEnd(first, "to", shapeId, undefined);
  delete first.waypoints;
  const second: WhiteboardConnector = {
    ...structuredClone(connector),
    id: uid("cn"),
    style: connector.style === "line" ? "line" : "arrow"
  };
  setEnd(second, "from", shapeId, undefined);
  if (connector.to !== undefined) setEnd(second, "to", connector.to, connector.toSide);
  delete second.labels;
  delete second.waypoints;
  const spec = finalize({
    ...session.spec,
    connectors: (session.spec.connectors ?? []).flatMap((item) =>
      item.id === id ? [first, second] : [item]
    )
  });
  return { spec, id: shapeId };
}

/** ⌘D / Alt-drag: copies of the items plus the connectors among them (and selected lines). */
export function duplicateWithConnectors(
  input: WhiteboardSpec,
  ids: string[]
): { spec: WhiteboardSpec; ids: string[]; offset: { dx: number; dy: number } } {
  const elementIds = ids.filter(
    (id) => !(input.connectors ?? []).some((connector) => connector.id === id)
  );
  const copied = duplicateItems(input, elementIds);
  const lines = connectorsAmong(input, [...copied.idMap.keys(), ...ids]).filter(
    (connector) =>
      ids.includes(connector.id) ||
      [connector.from, connector.to].every((end) => end === undefined || copied.idMap.has(end))
  );
  if (lines.length === 0) return { spec: copied.spec, ids: copied.ids, offset: copied.offset };
  const clones = cloneConnectors(lines, copied.idMap, copied.offset.dx, copied.offset.dy);
  const spec = finalize({
    ...copied.spec,
    connectors: [...(copied.spec.connectors ?? []), ...clones]
  });
  // A copy that would join the very same pair again is not kept (one connector per pair).
  const kept = clones
    .filter((clone) => spec.connectors?.some((item) => item.id === clone.id))
    .map((clone) => clone.id);
  return { spec, ids: [...copied.ids, ...kept], offset: copied.offset };
}

/** Connectors that travel with a copy of `ids`: selected ones, and ones whose attached ends are all copied. */
export function connectorsAmong(
  spec: WhiteboardSpec,
  ids: ReadonlyArray<string>
): WhiteboardConnector[] {
  const set = new Set(ids);
  return (spec.connectors ?? []).filter((connector) => {
    if (set.has(connector.id)) return true;
    const ends = [connector.from, connector.to].filter((end): end is string => end !== undefined);
    return ends.length > 0 && ends.every((end) => set.has(end));
  });
}

/** Copies of connectors re-pointed at copied items (`idMap`), free points and bends shifted. */
export function cloneConnectors(
  connectors: WhiteboardConnector[],
  idMap: ReadonlyMap<string, string>,
  dx: number,
  dy: number
): WhiteboardConnector[] {
  const shift = (point: WhiteboardPoint): WhiteboardPoint => ({ x: point.x + dx, y: point.y + dy });
  return connectors.map((connector) => {
    const copy = structuredClone(connector);
    copy.id = uid("cn");
    if (copy.from !== undefined) copy.from = idMap.get(copy.from) ?? copy.from;
    if (copy.to !== undefined) copy.to = idMap.get(copy.to) ?? copy.to;
    if (copy.fromPoint) copy.fromPoint = shift(copy.fromPoint);
    if (copy.toPoint) copy.toPoint = shift(copy.toPoint);
    if (copy.waypoints) copy.waypoints = copy.waypoints.map(shift);
    return copy;
  });
}
