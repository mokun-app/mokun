/**
 * Connector document operations: connect, re-attach an end, label, insert a
 * shape on a line, and copy lines with their items. An end is an item id — it follows the
 * item — or a free board point (Miro's standalone line end). Pure
 * `spec → spec`, re-normalized.
 */

import {
  connectorLabelPoint,
  connectorLayout,
  type ConnectorSide
} from "../whiteboard/whiteboard-connector-route.js";
import type {
  WhiteboardConnector,
  WhiteboardPoint,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { duplicateItems, editorSession, finalize, ownerAt } from "./commands.js";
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
  const session = editorSession(input);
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
