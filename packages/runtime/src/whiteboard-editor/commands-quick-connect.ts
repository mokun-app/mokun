/**
 * Miro's one-click creation from a side dot: connect to the neighbor on that
 * side, else a blank connected copy of the item. Pure `spec → spec`.
 */

import type { ConnectorSide } from "../whiteboard/whiteboard-connector-route.js";
import { elementBoardRect, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import type {
  WhiteboardElement,
  WhiteboardPoint,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { editorSession, finalize, locate, ownerAt } from "./commands.js";
import { connect, type ConnectorEnds } from "./commands-connectors.js";
import { uid } from "./dom.js";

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
  { kind: "connect"; targetId: string } | { kind: "create"; rect: Rect; source: WhiteboardElement };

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
  const session = editorSession(input);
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
