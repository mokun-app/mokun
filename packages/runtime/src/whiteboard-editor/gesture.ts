/**
 * A pointer gesture the controller hands the drag to (resize, scale, rotate,
 * pen, eraser, bend, label). The controller throttles `update` to one call
 * per frame, redraws the overlay after it, and routes release / cancel —
 * each gesture owns its preview and its single commit.
 */

import type { Actions } from "./actions.js";
import type { BoardView } from "./board-view.js";
import type { EditorContext } from "./context.js";
import type { Point } from "./hit-test.js";
import type { OverlayView } from "./overlay.js";

export interface Gesture {
  update(point: Point, event: PointerEvent): void;
  finish(point: Point, event: PointerEvent): void;
  cancel(): void;
}

export interface GestureEnv {
  context: EditorContext;
  board: BoardView;
  overlay: OverlayView;
  actions: Actions;
}

export function rotatePoint(point: Point, center: Point, degrees: number): Point {
  if (!degrees) return point;
  const radians = (degrees * Math.PI) / 180;
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: center.y + dx * Math.sin(radians) + dy * Math.cos(radians)
  };
}
