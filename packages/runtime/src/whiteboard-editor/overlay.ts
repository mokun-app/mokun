/**
 * Screen-space overlay above the board, redrawn from state + transient
 * gesture data and never saved: selection (turned with its item), resize and
 * rotate handles, group handles for a multi-selection, marquee, snap guides,
 * insert ghost, live pen / eraser, connector chrome (overlay-connector.ts),
 * and item marks (overlay-marks.ts).
 */

import type { ConnectorSide } from "../whiteboard/whiteboard-connector-route.js";
import { rotatedBounds, targetBoardRect, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement } from "../whiteboard/whiteboard-owners.js";
import type { WhiteboardPoint } from "../whiteboard/whiteboard-spec-types.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { rotatePoint } from "./gesture.js";
import { selectionRect, unionRect, type Point } from "./hit-test.js";
import {
  drawAnchors,
  drawConnectorEnds,
  drawConnectorHalo,
  drawLinkDots,
  type ConnectorChromeCallbacks
} from "./overlay-connector.js";
import { boardPath, overlayBox, screenPolyline } from "./overlay-draw.js";
import {
  drawLockBadge,
  drawPins,
  drawReactions,
  drawSearchHits,
  drawVotes,
  type MarkCallbacks
} from "./overlay-marks.js";

export type HandleName = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface Transient {
  dragOffset?: { dx: number; dy: number };
  resize?: { id: string; box: Rect };
  /** Multi-selection scale: the group box `from` becoming `to`. */
  scale?: { from: Rect; to: Rect };
  rotate?: { id: string; degrees: number };
  marquee?: Rect;
  guides?: Array<{ axis: "x" | "y"; at: number }>;
  ghost?: Rect;
  pen?: { points: Point[]; highlight: boolean };
  eraser?: Point;
  /** Live connector path (board space) while linking or re-attaching an end. */
  link?: { d: string; heads: string[]; target?: string; side?: ConnectorSide };
  /** Connector being re-attached (drawn by `link` instead). */
  rewiring?: string;
  /** Hovered side dot of item `id`: what a click creates (route + ghost item, or the neighbor it links). */
  quick?: {
    id: string;
    side: ConnectorSide;
    d: string;
    heads: string[];
    target?: string;
    ghost?: { rect: Rect; d: string };
  };
  /** Waypoints of the connector whose bend is being dragged. */
  bend?: { id: string; waypoints: WhiteboardPoint[] };
  /** Search hits (⌘F) and the focused one. */
  search?: { ids: string[]; current?: string };
  hoverId?: string;
}

export interface OverlayCallbacks extends ConnectorChromeCallbacks, MarkCallbacks {
  onHandleDown(handle: HandleName, event: PointerEvent): void;
  onRotateDown(event: PointerEvent): void;
}

const HANDLE_CURSORS: Record<HandleName, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize"
};

export class OverlayView {
  transient: Transient = {};

  constructor(
    private readonly context: EditorContext,
    private readonly callbacks: OverlayCallbacks
  ) {}

  draw(): void {
    const { overlay } = this.context.layers;
    const state = this.context.store.state;
    clear(overlay);
    if (state.presenting !== undefined) return;
    const t = this.transient;
    const spec = state.spec;
    const connectorIds = new Set((spec.connectors ?? []).map((item) => item.id));
    const busy = Boolean(t.dragOffset || t.link || t.scale || t.rotate || t.resize);

    this.drawHover(connectorIds);

    const boxes: Array<{ rect: Rect; degrees: number }> = [];
    for (const id of state.selection) {
      if (connectorIds.has(id)) {
        if (id !== t.rewiring && !t.dragOffset && !t.bend)
          drawConnectorHalo(this.context, id, true);
        continue;
      }
      const rect = t.resize?.id === id ? t.resize.box : selectionRect(spec, id);
      if (!rect) continue;
      const degrees =
        t.rotate?.id === id
          ? t.rotate.degrees
          : (findOwnedElement(spec, id)?.element.rotation ?? 0);
      boxes.push({
        rect: t.dragOffset
          ? { ...rect, x: rect.x + t.dragOffset.dx, y: rect.y + t.dragOffset.dy }
          : rect,
        degrees
      });
    }
    if (!t.scale)
      for (const { rect, degrees } of boxes)
        overlay.append(overlayBox("wb-sel", this.context.screenRect(rect), 3, degrees));
    const group =
      t.scale?.to ?? unionRect(boxes.map(({ rect, degrees }) => rotatedBounds(rect, degrees)));
    const editable = !state.readOnly && state.tool === "select" && !state.editingId;
    if (group && (boxes.length > 1 || t.scale)) {
      overlay.append(overlayBox("wb-sel is-group", this.context.screenRect(group), 8));
      if (editable && !busy && this.unlocked(state.selection))
        this.drawHandles(this.context.screenRect(group), 0, ["nw", "ne", "se", "sw"], 8);
    }

    const single = state.selection.length === 1 ? state.selection[0] : undefined;
    // A dot preview lives only while its item is the one selected (Esc, undo, a model edit).
    if (t.quick && (t.quick.id !== single || !editable || busy)) delete t.quick;
    if (single !== undefined && connectorIds.has(single) && editable && !t.dragOffset && !t.link) {
      drawConnectorEnds(
        this.context,
        this.callbacks,
        single,
        t.bend?.id === single ? t.bend.waypoints : undefined
      );
    }
    const only = boxes.length === 1 && state.selection.length === 1 ? boxes[0] : undefined;
    const element = single ? findOwnedElement(spec, single)?.element : undefined;
    const locked =
      element?.locked === true || spec.frames.some((frame) => frame.id === single && frame.locked);
    if (only && single && editable && !busy && element?.kind !== "stroke" && !locked) {
      const screen = this.context.screenRect(only.rect);
      this.drawHandles(screen, only.degrees, Object.keys(HANDLE_CURSORS) as HandleName[], 0);
      if (element) {
        this.drawRotateHandle(screen, only.degrees);
        drawLinkDots(this.context, this.callbacks, single, t.quick?.side);
      }
    }
    this.drawLockBadges();

    this.drawGestures();
    if (t.search) drawSearchHits(this.context, t.search.ids, t.search.current);
    drawVotes(this.context);
    drawReactions(this.context, this.callbacks);
    drawPins(this.context, this.callbacks);
  }

  /** Outline (or halo, for a line) of the item under the pointer that is not selected. */
  private drawHover(connectorIds: ReadonlySet<string>): void {
    const { overlay } = this.context.layers;
    const state = this.context.store.state;
    const t = this.transient;
    const spec = state.spec;
    if (t.hoverId && !state.selection.includes(t.hoverId) && t.hoverId !== t.link?.target) {
      if (connectorIds.has(t.hoverId)) drawConnectorHalo(this.context, t.hoverId, false);
      else {
        const rect = targetBoardRect(spec, t.hoverId);
        if (rect) overlay.append(overlayBox("wb-hover", this.context.screenRect(rect)));
        if (state.tool === "connector" && !t.link) drawAnchors(this.context, t.hoverId, undefined);
      }
    }
  }

  private drawLockBadges(): void {
    const state = this.context.store.state;
    const spec = state.spec;
    for (const id of state.selection) {
      if (
        findOwnedElement(spec, id)?.element.locked ||
        spec.frames.some((frame) => frame.id === id && frame.locked)
      )
        drawLockBadge(this.context, id);
    }
  }

  private unlocked(ids: ReadonlyArray<string>): boolean {
    const spec = this.context.store.state.spec;
    return ids.some(
      (id) =>
        !findOwnedElement(spec, id)?.element.locked &&
        !spec.frames.some((frame) => frame.id === id && frame.locked)
    );
  }

  /** Marquee, guides, insert ghost, live pen / eraser, side-dot preview, live link. */
  private drawGestures(): void {
    const overlay = this.context.layers.overlay;
    const t = this.transient;
    const state = this.context.store.state;
    if (t.marquee) overlay.append(overlayBox("wb-marquee", this.context.screenRect(t.marquee)));
    if (t.ghost) overlay.append(overlayBox("wb-ghost", this.context.screenRect(t.ghost)));
    for (const guide of t.guides ?? []) {
      const screen = this.context.toScreen(
        guide.axis === "x" ? { x: guide.at, y: 0 } : { x: 0, y: guide.at }
      );
      overlay.append(
        h("div", {
          class: "wb-guide",
          style:
            guide.axis === "x"
              ? { left: `${screen.x}px`, top: "0", width: "1px", height: "100%" }
              : { top: `${screen.y}px`, left: "0", height: "1px", width: "100%" }
        })
      );
    }
    if (t.pen && t.pen.points.length > 1) {
      const highlight = t.pen.highlight;
      overlay.append(
        screenPolyline(
          this.context,
          t.pen.points,
          highlight && state.penColor === "#e0501a" ? "#f5d33d" : state.penColor,
          (highlight ? 18 : 3) * state.camera.zoom,
          highlight ? 0.5 : 1
        )
      );
    }
    if (t.eraser) {
      const at = this.context.toScreen(t.eraser);
      overlay.append(
        h("div", { class: "wb-eraser", style: { left: `${at.x}px`, top: `${at.y}px` } })
      );
    }
    if (t.quick) {
      if (t.quick.target) {
        const rect = targetBoardRect(state.spec, t.quick.target);
        if (rect) overlay.append(overlayBox("wb-target", this.context.screenRect(rect), 4));
      }
      if (t.quick.ghost)
        overlay.append(
          boardPath(
            this.context,
            t.quick.ghost.d,
            [],
            "var(--accent)",
            1.5,
            t.quick.ghost.rect,
            true
          )
        );
      overlay.append(
        boardPath(this.context, t.quick.d, t.quick.heads, "var(--accent)", 2, undefined, true)
      );
    }
    if (t.link) {
      if (t.link.target) {
        const rect = targetBoardRect(state.spec, t.link.target);
        if (rect) overlay.append(overlayBox("wb-target", this.context.screenRect(rect), 4));
        drawAnchors(this.context, t.link.target, t.link.side);
      }
      overlay.append(boardPath(this.context, t.link.d, t.link.heads, "var(--accent)", 2));
    }
  }

  /** Resize handles on a (possibly turned) screen rect; `pad` for the group box. */
  private drawHandles(rect: Rect, degrees: number, names: HandleName[], pad: number): void {
    const r = {
      x: rect.x - pad,
      y: rect.y - pad,
      width: rect.width + pad * 2,
      height: rect.height + pad * 2
    };
    const center = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    const spots: Record<HandleName, Point> = {
      nw: { x: r.x, y: r.y },
      n: { x: center.x, y: r.y },
      ne: { x: r.x + r.width, y: r.y },
      e: { x: r.x + r.width, y: center.y },
      se: { x: r.x + r.width, y: r.y + r.height },
      s: { x: center.x, y: r.y + r.height },
      sw: { x: r.x, y: r.y + r.height },
      w: { x: r.x, y: center.y }
    };
    for (const name of names) {
      const at = rotatePoint(spots[name], center, degrees);
      const handle = h("div", {
        class: "wb-handle",
        style: { left: `${at.x}px`, top: `${at.y}px`, cursor: HANDLE_CURSORS[name] }
      });
      handle.addEventListener("pointerdown", (event) => this.callbacks.onHandleDown(name, event));
      this.context.layers.overlay.append(handle);
    }
  }

  /** Round arrow above the top edge: drag to turn the item. */
  private drawRotateHandle(rect: Rect, degrees: number): void {
    const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const at = rotatePoint({ x: center.x, y: rect.y - 30 }, center, degrees);
    const handle = h("div", {
      class: "wb-rotate",
      title: "Drag to rotate · ⇧ snaps to 15°",
      style: { left: `${at.x}px`, top: `${at.y}px` }
    });
    handle.addEventListener("pointerdown", (event) => this.callbacks.onRotateDown(event));
    this.context.layers.overlay.append(handle);
  }
}
