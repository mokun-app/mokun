/**
 * Connector gestures, as Miro and Mural do them:
 * - Arrow tool (A): press anywhere and drag. Each end attaches to the item
 *   under it (snapping to the side anchor under the pointer) or stays a free
 *   point on the board.
 * - Side dots of a selected item: click = one-click creation (an arrow to the
 *   unjoined neighbor on that side, else a blank connected copy — previewed on
 *   hover); drag = draw an arrow from that side onto an item, or drop it on
 *   empty board for a blank connected copy there (⌘/Ctrl: a free end).
 * - End handles of a selected arrow: drag onto another item to re-attach, or
 *   anywhere to move a free end.
 * Shift locks a free end to 45° steps; ⌘/Ctrl draws without snapping to items.
 * The live preview is the real route from the shared router.
 */

import {
  CONNECTOR_SIDES,
  connectorEndRect,
  connectorGeometry,
  facingSides,
  sideAnchor,
  type ConnectorRouteOptions,
  type ConnectorSide
} from "../whiteboard/whiteboard-connector-route.js";
import { connectorTargetBox, pointRect, type EndBox } from "../whiteboard/whiteboard-geometry.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { shapePath } from "../whiteboard/whiteboard-shapes.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { locate } from "./commands.js";
import { holdsText } from "./commands-format.js";
import {
  connect,
  rewireConnector,
  type ConnectorEnds,
  type EndRef
} from "./commands-connectors.js";
import { connectCopyAt, planQuickConnect, quickConnect } from "./commands-quick-connect.js";
import { mindQuickAdd } from "./commands-blocks.js";
import { hitTest, type Point } from "./hit-test.js";
import type { Transient } from "./overlay.js";

export interface LinkTarget {
  id: string;
  side?: ConnectorSide;
}

export interface LinkModifiers {
  /** Shift: free end in 45° steps. */
  straight?: boolean;
  /** ⌘/Ctrl: never attach to an item. */
  free?: boolean;
}

export type LinkDrag =
  | {
      kind: "link";
      /** Item id the arrow starts on, or the free start point. */
      from: EndRef;
      /** Side the arrow leaves (the dot, or the anchor under the Arrow tool). */
      fromSide: ConnectorSide | undefined;
      /** Started on a side dot: a click without a drag is one-click creation. */
      viaDot: boolean;
      start: Point;
      moved: boolean;
      target: LinkTarget | undefined;
      end: Point;
      /** ⌘/Ctrl was held at the last move: the end stays free. */
      free?: boolean;
    }
  | {
      kind: "rewire";
      id: string;
      end: "from" | "to";
      start: Point;
      moved: boolean;
      target: LinkTarget | undefined;
      point: Point;
    };

export interface LinkResult {
  spec: WhiteboardSpec;
  selection: string[];
  /** New text, sticky, or shape to open for typing right away. */
  editId?: string;
}

/** Screen pixels within which an end snaps to a side anchor. */
const SNAP_PX = 18; // @provenance design
/**
 * A drag shorter than this (screen px) is a click: nothing on empty board, one-click creation on a dot.
 * @provenance design
 */
const MIN_DRAG_PX = 12;

function nearestSide(rect: EndBox, point: Point, reach: number): ConnectorSide | undefined {
  let best: { side: ConnectorSide; distance: number } | undefined;
  for (const side of CONNECTOR_SIDES) {
    const anchor = sideAnchor(rect, side);
    const distance = Math.hypot(anchor.x - point.x, anchor.y - point.y);
    if (distance <= reach && (!best || distance < best.distance)) best = { side, distance };
  }
  return best?.side;
}

/**
 * What a connector end would attach to at a board point: the element under
 * it, a frame by its name chip, or an item whose anchor dot sits just outside
 * its edge — plus the snapped side, if the pointer is on an anchor.
 */
export function linkTarget(
  spec: WhiteboardSpec,
  point: Point,
  zoom: number,
  exclude?: string
): LinkTarget | undefined {
  const reach = SNAP_PX / zoom;
  let id: string | undefined;
  const hit = hitTest(spec, point, zoom, { connectors: false });
  if (hit?.kind === "element") id = hit.id;
  else if (hit?.kind === "frame") {
    const frame = spec.frames.find((item) => item.id === hit.id);
    if (frame && point.y < frame.box.y) id = frame.id;
  }
  if (id === exclude) id = undefined;
  if (!id) {
    for (const { element } of ownedElements(spec, { visibleOnly: true })) {
      if (element.kind === "stroke" || element.id === exclude) continue;
      const rect = connectorTargetBox(spec, element.id);
      if (rect && nearestSide(rect, point, reach)) id = element.id;
    }
  }
  if (!id) return undefined;
  const rect = connectorTargetBox(spec, id);
  const side = rect ? nearestSide(rect, point, reach) : undefined;
  return side ? { id, side } : { id };
}

/** Keep only the sides the user chose that differ from the automatic pick. */
function explicitEnds(
  from: EndBox,
  to: EndBox,
  fromSide: ConnectorSide | undefined,
  toSide: ConnectorSide | undefined
): ConnectorEnds {
  const [autoFrom, autoTo] = facingSides(from, to);
  return {
    ...(fromSide && fromSide !== autoFrom ? { fromSide } : {}),
    ...(toSide && toSide !== autoTo ? { toSide } : {})
  };
}

/** A free end locked to 45° steps around `origin`. */
function straighten(origin: Point, point: Point): Point {
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const length = Math.hypot(dx, dy);
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: origin.x + Math.cos(angle) * length, y: origin.y + Math.sin(angle) * length };
}

function refRect(spec: WhiteboardSpec, ref: EndRef): EndBox | undefined {
  return typeof ref === "string" ? connectorTargetBox(spec, ref) : pointRect(ref);
}

function contains(rect: EndBox, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function centerOf(rect: EndBox): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** Move the gesture to a board point; returns the live route for the overlay. */
export function updateLink(
  spec: WhiteboardSpec,
  drag: LinkDrag,
  point: Point,
  zoom: number,
  keys: LinkModifiers = {}
): Transient["link"] {
  if (drag.kind === "link") {
    const from = refRect(spec, drag.from);
    if (!from) return undefined;
    drag.free = keys.free === true;
    drag.target = keys.free
      ? undefined
      : linkTarget(spec, point, zoom, typeof drag.from === "string" ? drag.from : undefined);
    drag.end = !drag.target && keys.straight ? straighten(centerOf(from), point) : point;
    const to = drag.target
      ? (connectorTargetBox(spec, drag.target.id) ?? pointRect(drag.end))
      : pointRect(drag.end);
    const options: ConnectorRouteOptions = {
      ...(drag.fromSide && typeof drag.from === "string" ? { fromSide: drag.fromSide } : {}),
      ...(drag.target?.side ? { toSide: drag.target.side } : {})
    };
    return routeOverlay(connectorGeometry(from, to, options), drag.target);
  }
  const connector = (spec.connectors ?? []).find((item) => item.id === drag.id);
  if (!connector) return undefined;
  const fixedEnd = drag.end === "from" ? "to" : "from";
  const fixed = connectorEndRect(spec, connector, fixedEnd);
  if (!fixed) return undefined;
  drag.target = keys.free ? undefined : linkTarget(spec, point, zoom, connector[fixedEnd]);
  drag.point = !drag.target && keys.straight ? straighten(centerOf(fixed), point) : point;
  const moving = drag.target
    ? (connectorTargetBox(spec, drag.target.id) ?? pointRect(drag.point))
    : pointRect(drag.point);
  const sideKey = drag.end === "from" ? "fromSide" : "toSide";
  const options: ConnectorRouteOptions = { ...connector };
  delete options[sideKey];
  if (drag.target?.side) options[sideKey] = drag.target.side;
  const geometry =
    drag.end === "from"
      ? connectorGeometry(moving, fixed, options)
      : connectorGeometry(fixed, moving, options);
  return routeOverlay(geometry, drag.target);
}

function routeOverlay(
  geometry: { d: string; heads: string[] },
  target: LinkTarget | undefined
): Transient["link"] {
  return {
    d: geometry.d,
    heads: geometry.heads,
    ...(target ? { target: target.id } : {}),
    ...(target?.side ? { side: target.side } : {})
  };
}

function withEditable(spec: WhiteboardSpec, id: string): LinkResult {
  return { spec, selection: [id], ...(holdsText(locate(spec, id)?.element) ? { editId: id } : {}) };
}

function finishRewire(
  spec: WhiteboardSpec,
  drag: Extract<LinkDrag, { kind: "rewire" }>
): LinkResult | undefined {
  if (!drag.moved) return undefined;
  const connector = (spec.connectors ?? []).find((item) => item.id === drag.id);
  if (!connector) return undefined;
  let next: WhiteboardSpec;
  if (drag.target) {
    const fixed = connectorEndRect(spec, connector, drag.end === "from" ? "to" : "from");
    const moving = connectorTargetBox(spec, drag.target.id);
    let side = drag.target.side;
    if (side && fixed && moving) {
      side =
        drag.end === "from"
          ? explicitEnds(moving, fixed, side, undefined).fromSide
          : explicitEnds(fixed, moving, undefined, side).toSide;
    }
    next = rewireConnector(spec, drag.id, drag.end, drag.target.id, side);
  } else {
    next = rewireConnector(spec, drag.id, drag.end, drag.point, undefined);
  }
  return next === spec ? undefined : { spec: next, selection: [drag.id] };
}

/** A side-dot click: an arrow to the unjoined neighbor there, else a connected copy (a mind node's "+"). */
function finishDotClick(
  spec: WhiteboardSpec,
  fromId: string,
  side: ConnectorSide
): LinkResult | undefined {
  // On a mind node the dot is Miro's "+": a laid-out child or sibling, ready to type.
  const mind = mindQuickAdd(spec, fromId, side);
  if (mind.id) return withEditable(mind.spec, mind.id);
  const result = quickConnect(spec, fromId, side);
  if (!result.id) return undefined;
  return result.created
    ? withEditable(result.spec, result.id)
    : { spec: result.spec, selection: [result.connectorId ?? result.id] };
}

/** The document change a released gesture makes (undefined: nothing). */
export function finishLink(
  spec: WhiteboardSpec,
  drag: LinkDrag,
  zoom: number
): LinkResult | undefined {
  if (drag.kind === "rewire") return finishRewire(spec, drag);
  const dot =
    drag.viaDot && drag.fromSide && typeof drag.from === "string"
      ? { id: drag.from, side: drag.fromSide }
      : undefined;
  // A press that barely moved is a click — a jittery click on a dot still creates.
  const short =
    Math.hypot(drag.end.x - drag.start.x, drag.end.y - drag.start.y) * zoom < MIN_DRAG_PX;
  if (!drag.moved || (short && !drag.target))
    return dot ? finishDotClick(spec, dot.id, dot.side) : undefined;
  const from = refRect(spec, drag.from);
  if (!from) return undefined;
  const fromSide = typeof drag.from === "string" ? drag.fromSide : undefined;
  // Dropped back on its own item: nothing to draw.
  if (!drag.target && typeof drag.from === "string" && contains(from, drag.end)) return undefined;
  if (drag.target) {
    const to = connectorTargetBox(spec, drag.target.id);
    const result = connect(
      spec,
      drag.from,
      drag.target.id,
      to ? explicitEnds(from, to, fromSide, drag.target.side) : {}
    );
    return result.id ? { spec: result.spec, selection: [result.id] } : undefined;
  }
  // From a dot onto empty board: a blank connected copy where it lands (Miro).
  if (dot && !drag.free) {
    const result = connectCopyAt(
      spec,
      dot.id,
      drag.end,
      explicitEnds(from, pointRect(drag.end), fromSide, undefined)
    );
    if (result.id) return withEditable(result.spec, result.id);
  }
  // Otherwise the end stays free where it lands.
  const result = connect(
    spec,
    drag.from,
    drag.end,
    explicitEnds(from, pointRect(drag.end), fromSide, undefined)
  );
  return result.id ? { spec: result.spec, selection: [result.id] } : undefined;
}

/** Overlay preview of a side-dot click: the route plus the neighbor it links, or a ghost of the copy. */
export function quickPreview(
  spec: WhiteboardSpec,
  id: string,
  side: ConnectorSide
): Transient["quick"] {
  const mind = mindQuickAdd(spec, id, side);
  if (mind.id) return mindPreview(mind.spec, id, mind.id, side);
  const from = connectorTargetBox(spec, id);
  const plan = planQuickConnect(spec, id, side);
  if (!from || !plan) return undefined;
  const to = plan.kind === "connect" ? connectorTargetBox(spec, plan.targetId) : plan.rect;
  if (!to) return undefined;
  const route = connectorGeometry(from, to);
  if (plan.kind === "connect")
    return { id, side, d: route.d, heads: route.heads, target: plan.targetId };
  const shape =
    plan.source.kind === "shape" && plan.source.shape !== "line" ? plan.source.shape : "roundRect";
  const ghost = shapePath(
    shape,
    plan.rect.width,
    plan.rect.height,
    0,
    plan.source.kind === "sticky" ? 6 : 12
  );
  return { id, side, d: route.d, heads: route.heads, ghost: { rect: plan.rect, d: ghost } };
}

/** Ghost of the node a mind "+" adds, where the re-laid-out map would put it. */
function mindPreview(
  next: WhiteboardSpec,
  sourceId: string,
  id: string,
  side: ConnectorSide
): Transient["quick"] {
  const rect = connectorTargetBox(next, id);
  const link = (next.connectors ?? []).find((connector) => connector.to === id);
  const from = link?.from ? connectorTargetBox(next, link.from) : undefined;
  if (!rect || !from || !link) return undefined;
  const route = connectorGeometry(from, rect, {
    style: "line",
    ...(link.fromSide ? { fromSide: link.fromSide } : {}),
    ...(link.toSide ? { toSide: link.toSide } : {})
  });
  return {
    id: sourceId,
    side,
    d: route.d,
    heads: route.heads,
    ghost: { rect, d: shapePath("roundRect", rect.width, rect.height, 0, 120) }
  };
}
