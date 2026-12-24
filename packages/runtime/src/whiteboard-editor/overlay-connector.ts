/**
 * Connector chrome in the overlay: the four side dots of a selected item,
 * snap anchors on a target, the halo along a line, its end handles, and —
 * Miro's path editing — blue bend handles (drag to move, double-click to
 * remove) and white midpoint dots (drag to add a bend).
 */

import {
  CONNECTOR_SIDES,
  sideAnchor,
  sideNormal,
  type ConnectorSide
} from "../whiteboard/whiteboard-connector-ends.js";
import {
  connectorFractionAt,
  connectorLabelPoint,
  connectorLayout
} from "../whiteboard/whiteboard-connector-route.js";
import { connectorTargetBox } from "../whiteboard/whiteboard-geometry.js";
import type { WhiteboardPoint } from "../whiteboard/whiteboard-spec-types.js";
import type { EditorContext } from "./context.js";
import { h } from "./dom.js";
import { boardPath } from "./overlay-draw.js";

export interface ConnectorChromeCallbacks {
  onLinkDotDown(side: ConnectorSide, event: PointerEvent): void;
  onLinkDotHover(side: ConnectorSide | undefined): void;
  onConnectorEndDown(end: "from" | "to", event: PointerEvent): void;
  /** `insert`: a midpoint dot (a new bend at `index`); otherwise the bend at `index`. */
  onBendDown(index: number, insert: boolean, event: PointerEvent): void;
  onBendRemove(index: number): void;
}

/**
 * Miro's four dots: click adds a connected item (or links the neighbor), drag
 * draws an arrow. Each sits just outside the anchor an arrow from that side
 * uses — on the drawn outline, turned with the item.
 */
export function drawLinkDots(
  context: EditorContext,
  callbacks: ConnectorChromeCallbacks,
  id: string,
  hot: ConnectorSide | undefined
): void {
  const box = connectorTargetBox(context.store.state.spec, id);
  if (!box) return;
  const offset = 18;
  for (const side of CONNECTOR_SIDES) {
    const anchor = context.toScreen(sideAnchor(box, side));
    const normal = sideNormal(box, side);
    const x = anchor.x + normal.x * offset;
    const y = anchor.y + normal.y * offset;
    const dot = h("div", {
      class: `wb-link-dot${hot === side ? " is-hot" : ""}`,
      title: "Click to add a connected item · drag to connect",
      style: { left: `${x}px`, top: `${y}px` }
    });
    dot.addEventListener("pointerdown", (event) => callbacks.onLinkDotDown(side, event));
    dot.addEventListener("pointerenter", () => callbacks.onLinkDotHover(side));
    // Every overlay redraw replaces the dots; the replaced dot's leave is not the
    // pointer leaving (acting on it cleared the preview, redrew, and looped).
    dot.addEventListener("pointerleave", () => {
      if (dot.isConnected) callbacks.onLinkDotHover(undefined);
    });
    context.layers.overlay.append(dot);
  }
}

/** Snap points on a connector target; the active one is where the arrow lands. */
export function drawAnchors(
  context: EditorContext,
  id: string,
  active: ConnectorSide | undefined
): void {
  const box = connectorTargetBox(context.store.state.spec, id);
  if (!box) return;
  for (const side of CONNECTOR_SIDES) {
    const at = context.toScreen(sideAnchor(box, side));
    context.layers.overlay.append(
      h("div", {
        class: `wb-anchor${side === active ? " is-active" : ""}`,
        style: { left: `${at.x}px`, top: `${at.y}px` }
      })
    );
  }
}

/** Accent halo along a connector's own path (selected or hovered). */
export function drawConnectorHalo(context: EditorContext, id: string, selected: boolean): void {
  const spec = context.store.state.spec;
  const connector = (spec.connectors ?? []).find((item) => item.id === id);
  const layout = connector ? connectorLayout(spec, connector) : undefined;
  if (!connector || !layout) return;
  const width = (connector.width ?? 2) * context.store.state.camera.zoom + (selected ? 7 : 5);
  const halo = boardPath(context, layout.d, [], "var(--accent)", width);
  halo.classList.add(selected ? "wb-halo" : "wb-halo-hover");
  context.layers.overlay.append(halo);
}

/**
 * End handles plus path editing for the selected connector. `bend` is a
 * live waypoint list while a bend is being dragged.
 */
export function drawConnectorEnds(
  context: EditorContext,
  callbacks: ConnectorChromeCallbacks,
  id: string,
  bend?: WhiteboardPoint[]
): void {
  const spec = context.store.state.spec;
  const stored = (spec.connectors ?? []).find((item) => item.id === id);
  if (!stored) return;
  const connector = bend ? { ...stored, waypoints: bend } : stored;
  const layout = connectorLayout(spec, connector);
  if (!layout) return;
  const overlay = context.layers.overlay;
  for (const [end, point] of [
    ["from", layout.start],
    ["to", layout.end]
  ] as const) {
    const at = context.toScreen(point);
    const free = connector[end] === undefined;
    const handle = h("div", {
      class: `wb-end-handle${free ? " is-free" : ""}`,
      title: free
        ? "Drag to move this end, or onto an item to attach it"
        : "Drag onto another item to re-attach",
      style: { left: `${at.x}px`, top: `${at.y}px` }
    });
    handle.addEventListener("pointerdown", (event) => callbacks.onConnectorEndDown(end, event));
    overlay.append(handle);
  }
  const waypoints = connector.waypoints ?? [];
  // White dots halfway between control points: drag one to bend the line there.
  const controls = [layout.start, ...waypoints, layout.end];
  for (let index = 0; index < controls.length - 1; index += 1) {
    const a = controls[index]!;
    const b = controls[index + 1]!;
    const onLine = connectorLabelPoint(
      layout,
      connectorFractionAt(layout, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    );
    const at = context.toScreen(onLine);
    const dot = h("div", {
      class: "wb-mid",
      title: "Drag to bend",
      style: { left: `${at.x}px`, top: `${at.y}px` }
    });
    dot.addEventListener("pointerdown", (event) => callbacks.onBendDown(index, true, event));
    overlay.append(dot);
  }
  waypoints.forEach((point, index) => {
    const at = context.toScreen(point);
    const handle = h("div", {
      class: "wb-bend",
      title: "Drag to move · double-click to remove",
      style: { left: `${at.x}px`, top: `${at.y}px` }
    });
    handle.addEventListener("pointerdown", (event) => callbacks.onBendDown(index, false, event));
    handle.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      callbacks.onBendRemove(index);
    });
    overlay.append(handle);
  });
}
