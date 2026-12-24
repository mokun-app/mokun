/**
 * Transform gestures: resize one item (turned items resize in their own
 * frame, the opposite corner stays put), scale a multi-selection as one
 * (proportional, like Miro), and rotate one item around its center (Shift
 * snaps to 15°, and it settles on right angles by itself).
 */

import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { RectLookup, Rect } from "../whiteboard/whiteboard-geometry.js";
import { connectorTargetBox } from "../whiteboard/whiteboard-geometry.js";
import { resizeItem } from "./commands.js";
import { rotateItem, scaleItems } from "./commands-arrange.js";
import { keepAspect, resizeBox, resizedRects } from "./gesture-geometry.js";
import { rotatePoint, type Gesture, type GestureEnv } from "./gesture.js";
import { snapBoxToGrid } from "./snap.js";
import type { Point } from "./hit-test.js";
import type { HandleName } from "./overlay.js";

const center = (rect: Rect): Point => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

/** Resize one element or frame; `rotation` is the element's turn (0 for frames). */
export class ResizeGesture implements Gesture {
  private box: Rect;

  constructor(
    private readonly env: GestureEnv,
    private readonly id: string,
    private readonly handle: HandleName,
    private readonly start: Point,
    private readonly origin: Rect,
    private readonly ownerOrigin: Point,
    private readonly rotation: number
  ) {
    this.box = origin;
  }

  update(point: Point, event: PointerEvent): void {
    // The pointer's travel measured along the item's own (turned) axes.
    const local = rotatePoint(point, this.start, -this.rotation);
    let box = resizeBox(this.origin, this.handle, local.x - this.start.x, local.y - this.start.y);
    if (event.shiftKey) box = keepAspect(this.origin, box, this.handle);
    else if (this.env.context.store.state.gridSnap && !this.rotation)
      box = snapBoxToGrid(box, this.handle);
    if (this.rotation) {
      // Keep the opposite corner in place: move the center along the turned axes.
      const shift = rotatePoint(center(box), center(this.origin), this.rotation);
      box = { ...box, x: shift.x - box.width / 2, y: shift.y - box.height / 2 };
    }
    this.box = box;
    const spec = this.env.context.store.state.spec;
    const connectors =
      (spec.connectors ?? []).length > 0
        ? resizedRects(spec, this.id, this.origin, box)
        : undefined;
    this.env.board.previewResize(this.id, this.ownerOrigin, box, connectors);
    this.env.overlay.transient.resize = { id: this.id, box };
  }

  finish(): void {
    this.env.actions.commit(resizeItem(this.env.context.store.state.spec, this.id, this.box));
  }

  cancel(): void {
    this.env.board.render(this.env.context.store.state.spec);
  }
}

/** Scale several items as one box (always proportional). */
export class ScaleGesture implements Gesture {
  private box: Rect;

  constructor(
    private readonly env: GestureEnv,
    private readonly ids: string[],
    private readonly handle: HandleName,
    private readonly start: Point,
    private readonly origin: Rect
  ) {
    this.box = origin;
  }

  update(point: Point): void {
    const grid = this.env.context.store.state.gridSnap;
    const raw = resizeBox(this.origin, this.handle, point.x - this.start.x, point.y - this.start.y);
    if (grid) Object.assign(raw, snapBoxToGrid(raw, this.handle));
    this.box = keepAspect(this.origin, raw, this.handle);
    const spec = this.env.context.store.state.spec;
    const factor = this.box.width / Math.max(1, this.origin.width);
    this.env.board.previewScale(
      this.ids,
      this.origin,
      this.box,
      factor,
      this.scaledConnectors(spec, factor)
    );
    this.env.overlay.transient.scale = { from: this.origin, to: this.box };
  }

  /** Connector preview: boxes of scaled items map along; the rest stay. */
  private scaledConnectors(
    spec: WhiteboardSpec,
    factor: number
  ): { rectOf: RectLookup; spec: WhiteboardSpec } | undefined {
    if ((spec.connectors ?? []).length === 0) return undefined;
    const map = (rect: Rect): Rect => ({
      x: this.box.x + (rect.x - this.origin.x) * factor,
      y: this.box.y + (rect.y - this.origin.y) * factor,
      width: rect.width * factor,
      height: rect.height * factor
    });
    const moving = new Set(this.ids);
    for (const frame of spec.frames)
      if (moving.has(frame.id)) for (const element of frame.elements) moving.add(element.id);
    const rectOf: RectLookup = (id) => {
      const rect = connectorTargetBox(spec, id);
      return rect && moving.has(id) ? { ...rect, ...map(rect) } : rect;
    };
    const lines = this.ids.filter((id) => (spec.connectors ?? []).some((item) => item.id === id));
    // Only selected lines' free ends and bends move; skip the spec copy when there are none.
    return {
      rectOf,
      spec: lines.length > 0 ? scaleItems(spec, lines, this.origin, this.box) : spec
    };
  }

  finish(): void {
    const spec = this.env.context.store.state.spec;
    if (this.box.width === this.origin.width && this.box.height === this.origin.height) return;
    this.env.actions.commit(scaleItems(spec, this.ids, this.origin, this.box));
  }

  cancel(): void {
    this.env.board.render(this.env.context.store.state.spec);
  }
}

/** Turn one item by dragging the rotate handle above it. */
export class RotateGesture implements Gesture {
  private rotation: number;
  private readonly startAngle: number;

  constructor(
    private readonly env: GestureEnv,
    private readonly id: string,
    private readonly pivot: Point,
    start: Point,
    private readonly base: number
  ) {
    this.startAngle = Math.atan2(start.y - pivot.y, start.x - pivot.x);
    this.rotation = base;
  }

  update(point: Point, event: PointerEvent): void {
    const angle = Math.atan2(point.y - this.pivot.y, point.x - this.pivot.x);
    let degrees = this.base + ((angle - this.startAngle) * 180) / Math.PI;
    degrees = ((degrees % 360) + 360) % 360;
    if (event.shiftKey) degrees = Math.round(degrees / 15) * 15;
    else {
      const right = Math.round(degrees / 90) * 90;
      if (Math.abs(degrees - right) < 4) degrees = right;
    }
    this.rotation = degrees % 360;
    this.env.board.previewRotate(this.id, this.rotation);
    this.env.overlay.transient.rotate = { id: this.id, degrees: this.rotation };
  }

  finish(): void {
    if (this.rotation === this.base) return;
    this.env.actions.commit(rotateItem(this.env.context.store.state.spec, this.id, this.rotation));
  }

  cancel(): void {
    this.env.board.render(this.env.context.store.state.spec);
  }
}
