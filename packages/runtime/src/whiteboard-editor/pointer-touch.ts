/**
 * Two-finger pinch and pan on touch screens (iPad), and Safari's trackpad
 * pinch (WebKit sends gesture events instead of ⌃-wheel). A second finger
 * cancels whatever the first one started and zooms around the fingers'
 * midpoint; lifting back to one finger ends the pinch.
 */

import type { EditorContext } from "./context.js";

interface Pinch {
  distance: number;
  mid: { x: number; y: number };
  zoom: number;
  camera: { x: number; y: number };
}

/** WebKit's GestureEvent (not in the DOM typings). */
interface GestureLike extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

export class TouchGestures {
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinch: Pinch | undefined;
  private gestureZoom = 1;

  constructor(
    private readonly context: EditorContext,
    private readonly cancelDrag: () => void
  ) {
    const viewport = context.layers.viewport;
    viewport.addEventListener("gesturestart", (event) => {
      event.preventDefault();
      this.gestureZoom = context.store.state.camera.zoom;
    });
    viewport.addEventListener("gesturechange", (event) => {
      event.preventDefault();
      const gesture = event as GestureLike;
      const rect = context.viewportRect();
      context.zoomAround(
        { x: gesture.clientX - rect.left, y: gesture.clientY - rect.top },
        this.gestureZoom * gesture.scale
      );
    });
    viewport.addEventListener("gestureend", (event) => event.preventDefault());
  }

  private local(point: { x: number; y: number }): { x: number; y: number } {
    const rect = this.context.viewportRect();
    return { x: point.x - rect.left, y: point.y - rect.top };
  }

  private measure(): { distance: number; mid: { x: number; y: number } } | undefined {
    const [a, b] = [...this.touches.values()];
    if (!a || !b) return undefined;
    return {
      distance: Math.hypot(b.x - a.x, b.y - a.y) || 1,
      mid: this.local({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    };
  }

  /** True when the event belongs to a pinch (the controller must ignore it). */
  down(event: PointerEvent): boolean {
    if (event.pointerType !== "touch") return false;
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.touches.size < 2) return false;
    this.cancelDrag();
    const measured = this.measure();
    if (measured) {
      const camera = this.context.store.state.camera;
      this.pinch = { ...measured, zoom: camera.zoom, camera: { x: camera.x, y: camera.y } };
    }
    return true;
  }

  move(event: PointerEvent): boolean {
    if (event.pointerType !== "touch" || !this.touches.has(event.pointerId)) return false;
    this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!this.pinch) return false;
    const measured = this.measure();
    if (!measured) return true;
    const start = this.pinch;
    const zoom = start.zoom * (measured.distance / start.distance);
    // Keep the board point under the starting midpoint under the moving midpoint.
    const boardX = (start.mid.x - start.camera.x) / start.zoom;
    const boardY = (start.mid.y - start.camera.y) / start.zoom;
    this.context.setCamera({
      zoom,
      x: measured.mid.x - boardX * zoom,
      y: measured.mid.y - boardY * zoom
    });
    return true;
  }

  up(event: PointerEvent): boolean {
    if (event.pointerType !== "touch") return false;
    this.touches.delete(event.pointerId);
    const pinching = this.pinch !== undefined;
    if (this.touches.size < 2) this.pinch = undefined;
    return pinching;
  }
}
