/**
 * What every part of the editor shares: the store, the host, the DOM layers,
 * and coordinate conversion. Parts talk through the store, never directly.
 */

import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import type { WhiteboardHost } from "./host.js";
import type { Point } from "./hit-test.js";
import { PageThumbnails } from "./page-thumbnails.js";
import { MAX_ZOOM, MIN_ZOOM, type Camera, type EditorStore } from "./state.js";

export interface EditorLayers {
  shadow: ShadowRoot;
  root: HTMLDivElement;
  viewport: HTMLDivElement;
  board: HTMLDivElement;
  overlay: HTMLDivElement;
  chrome: HTMLDivElement;
}

export class EditorContext {
  private cameraAnimation = 0;
  /** Pictures of the board's design-page elements, asked of the host. */
  readonly pages: PageThumbnails;

  constructor(
    readonly store: EditorStore,
    readonly host: WhiteboardHost,
    readonly layers: EditorLayers,
    lifetime?: AbortSignal
  ) {
    this.pages = new PageThumbnails(host, lifetime);
  }

  viewportRect(): DOMRect {
    return this.layers.viewport.getBoundingClientRect();
  }

  /** Client (event) coordinates → board pixels. */
  boardPoint(clientX: number, clientY: number): Point {
    const rect = this.viewportRect();
    const { x, y, zoom } = this.store.state.camera;
    return { x: (clientX - rect.left - x) / zoom, y: (clientY - rect.top - y) / zoom };
  }

  /** Board pixels → viewport-local screen pixels. */
  toScreen(point: Point): Point {
    const { x, y, zoom } = this.store.state.camera;
    return { x: point.x * zoom + x, y: point.y * zoom + y };
  }

  screenRect(rect: Rect): Rect {
    const origin = this.toScreen(rect);
    const zoom = this.store.state.camera.zoom;
    return { x: origin.x, y: origin.y, width: rect.width * zoom, height: rect.height * zoom };
  }

  setCamera(camera: Camera): void {
    this.store.set({ camera: { ...camera, zoom: clampZoom(camera.zoom) } }, "camera");
  }

  stopCamera(): void {
    if (this.cameraAnimation) cancelAnimationFrame(this.cameraAnimation);
    this.cameraAnimation = 0;
  }

  /** Ease the camera to a target over ~240 ms. */
  animateCamera(target: Camera): void {
    this.stopCamera();
    const from = this.store.state.camera;
    const to = { ...target, zoom: clampZoom(target.zoom) };
    let started = 0;
    const step = (now: number) => {
      if (!started) started = now;
      const t = Math.min(1, (now - started) / 240);
      const e = 1 - Math.pow(1 - t, 3);
      this.store.set(
        {
          camera: {
            x: from.x + (to.x - from.x) * e,
            y: from.y + (to.y - from.y) * e,
            zoom: from.zoom + (to.zoom - from.zoom) * e
          }
        },
        "camera"
      );
      this.cameraAnimation = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.cameraAnimation = requestAnimationFrame(step);
  }

  /** Zoom keeping the board point under a viewport-local point fixed. */
  zoomAround(local: Point, zoom: number, animate = false): void {
    const camera = this.store.state.camera;
    const next = clampZoom(zoom);
    const boardX = (local.x - camera.x) / camera.zoom;
    const boardY = (local.y - camera.y) / camera.zoom;
    const target = { zoom: next, x: local.x - boardX * next, y: local.y - boardY * next };
    if (animate) this.animateCamera(target);
    else this.setCamera(target);
  }

  zoomCenter(zoom: number): void {
    const rect = this.viewportRect();
    this.zoomAround({ x: rect.width / 2, y: rect.height / 2 }, zoom, true);
  }

  /** Trackpad / wheel: pinch or ⌘-scroll zooms around the pointer, plain scroll pans. */
  wheel(event: WheelEvent): void {
    event.preventDefault();
    this.stopCamera();
    const rect = this.viewportRect();
    const camera = this.store.state.camera;
    if (event.ctrlKey || event.metaKey) {
      const gain = event.deltaMode === 1 ? 0.05 : 0.0025;
      this.zoomAround(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        camera.zoom * Math.exp(-event.deltaY * gain)
      );
    } else {
      const scale = event.deltaMode === 1 ? 16 : 1;
      this.setCamera({
        ...camera,
        x: camera.x - event.deltaX * scale,
        y: camera.y - event.deltaY * scale
      });
    }
  }

  /** Fit a board rect into the viewport (never beyond 100%). */
  fit(rect: Rect | undefined, maxZoom = 1, animate = true): void {
    if (!rect) return;
    const view = this.viewportRect();
    const pad = 72;
    const zoom = clampZoom(
      Math.min(
        (view.width - pad * 2) / Math.max(1, rect.width),
        (view.height - pad * 2) / Math.max(1, rect.height),
        maxZoom
      )
    );
    const target = {
      zoom,
      x: (view.width - rect.width * zoom) / 2 - rect.x * zoom,
      y: (view.height - rect.height * zoom) / 2 - rect.y * zoom
    };
    if (animate) this.animateCamera(target);
    else this.setCamera(target);
  }
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}
