/**
 * Pen gestures: ink and highlighter strokes, and the eraser — dragging over
 * pen strokes removes the ones it touches (Miro's eraser works on whole
 * strokes). Touched strokes fade while the eraser moves.
 */

import { ownedElements } from "../whiteboard/whiteboard-owners.js";
import { deleteItems } from "./commands.js";
import { insertStroke } from "./commands-insert.js";
import { unlockedIds } from "./commands-arrange.js";
import type { Gesture, GestureEnv } from "./gesture.js";
import { distanceToSegment, type Point } from "./hit-test.js";

/**
 * Highlighter ink: wide and translucent, so text stays readable through it.
 * @provenance design
 */
const HIGHLIGHT_WIDTH = 18;

export class PenGesture implements Gesture {
  private readonly points: Point[];

  constructor(
    private readonly env: GestureEnv,
    start: Point,
    private readonly highlight: boolean
  ) {
    this.points = [start];
  }

  update(point: Point): void {
    const zoom = this.env.context.store.state.camera.zoom;
    const last = this.points[this.points.length - 1]!;
    if (Math.hypot(point.x - last.x, point.y - last.y) * zoom > 1.5) this.points.push(point);
    this.env.overlay.transient.pen = { points: this.points, highlight: this.highlight };
  }

  finish(): void {
    if (this.points.length < 2) return;
    const state = this.env.context.store.state;
    const color = this.highlight && state.penColor === "#e0501a" ? "#f5d33d" : state.penColor;
    const result = insertStroke(
      state.spec,
      this.points,
      color,
      this.highlight ? HIGHLIGHT_WIDTH : 3,
      this.highlight
    );
    this.env.actions.commit(result.spec);
  }

  cancel(): void {
    delete this.env.overlay.transient.pen;
  }
}

export class EraseGesture implements Gesture {
  private readonly hits = new Set<string>();
  private last: Point;

  constructor(
    private readonly env: GestureEnv,
    start: Point
  ) {
    this.last = start;
    this.sweep(start);
  }

  /** Strokes within reach of the eraser's path since the last frame. */
  private sweep(point: Point): void {
    const state = this.env.context.store.state;
    const reach = 8 / state.camera.zoom;
    for (const { element } of ownedElements(state.spec, { visibleOnly: true })) {
      if (element.kind !== "stroke" || this.hits.has(element.id) || element.locked) continue;
      const touched = element.points.some((p, index) => {
        const next = element.points[index + 1] ?? p;
        return (
          Math.min(distanceToSegment(p, this.last, point), distanceToSegment(this.last, p, next)) <=
          reach + element.width / 2
        );
      });
      if (!touched) continue;
      this.hits.add(element.id);
      this.env.board.setFaded(element.id, true);
    }
    this.last = point;
  }

  update(point: Point): void {
    this.sweep(point);
    this.env.overlay.transient.eraser = point;
  }

  finish(): void {
    const spec = this.env.context.store.state.spec;
    const ids = unlockedIds(spec, [...this.hits]);
    if (ids.length > 0) this.env.actions.commit(deleteItems(spec, ids));
  }

  cancel(): void {
    for (const id of this.hits) this.env.board.setFaded(id, false);
  }
}
