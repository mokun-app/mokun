/** The minimap: draws the board, the view rectangle, and pans on a press. */

import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import type { EditorContext } from "./context.js";

/** Draw the whole board and the current view into the minimap canvas. */
export function drawMinimap(
  context: EditorContext,
  minimap: HTMLDivElement,
  canvas: HTMLCanvasElement
): void {
  const state = context.store.state;
  const bounds = boardBounds(state.spec);
  const ratio = window.devicePixelRatio || 1;
  const width = 200;
  const height = 140;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const g = canvas.getContext("2d");
  if (!g || !bounds) return;
  g.scale(ratio, ratio);
  g.fillStyle = state.spec.board.color;
  g.fillRect(0, 0, width, height);
  const view = context.viewportRect();
  const camera = state.camera;
  const visible = {
    x: -camera.x / camera.zoom,
    y: -camera.y / camera.zoom,
    width: view.width / camera.zoom,
    height: view.height / camera.zoom
  };
  const minX = Math.min(bounds.x, visible.x);
  const minY = Math.min(bounds.y, visible.y);
  const maxX = Math.max(bounds.x + bounds.width, visible.x + visible.width);
  const maxY = Math.max(bounds.y + bounds.height, visible.y + visible.height);
  const scale = Math.min((width - 16) / (maxX - minX), (height - 16) / (maxY - minY));
  const map = (x: number, y: number) => ({
    x: 8 + (x - minX) * scale,
    y: 8 + (y - minY) * scale
  });
  for (const frame of state.spec.frames) {
    if (frame.hidden) continue;
    const at = map(frame.box.x, frame.box.y);
    g.fillStyle = "#ffffff";
    g.strokeStyle = "rgba(90,62,40,.25)";
    g.fillRect(at.x, at.y, frame.box.width * scale, frame.box.height * scale);
    g.strokeRect(at.x, at.y, frame.box.width * scale, frame.box.height * scale);
  }
  // Stickies (framed and free) as colored dots of paper.
  for (const { owner, element } of ownedElements(state.spec, { visibleOnly: true })) {
    if (element.kind !== "sticky") continue;
    g.fillStyle = element.color;
    const e = map(owner.box.x + element.box.x, owner.box.y + element.box.y);
    g.fillRect(
      e.x,
      e.y,
      Math.max(1, element.box.width * scale),
      Math.max(1, element.box.height * scale)
    );
  }
  const v = map(visible.x, visible.y);
  g.strokeStyle =
    getComputedStyle(context.layers.root).getPropertyValue("--accent").trim() || "#c27a36";
  g.lineWidth = 2;
  g.strokeRect(v.x, v.y, visible.width * scale, visible.height * scale);
  minimap.dataset.scale = String(scale);
  minimap.dataset.minX = String(minX);
  minimap.dataset.minY = String(minY);
}

export function navigateMinimap(
  context: EditorContext,
  minimap: HTMLDivElement,
  event: PointerEvent
): void {
  event.stopPropagation();
  const rect = minimap.getBoundingClientRect();
  const scale = Number(minimap.dataset.scale);
  if (!scale) return;
  const boardX = Number(minimap.dataset.minX) + (event.clientX - rect.left - 8) / scale;
  const boardY = Number(minimap.dataset.minY) + (event.clientY - rect.top - 8) / scale;
  const view = context.viewportRect();
  const zoom = context.store.state.camera.zoom;
  context.animateCamera({
    zoom,
    x: view.width / 2 - boardX * zoom,
    y: view.height / 2 - boardY * zoom
  });
}
