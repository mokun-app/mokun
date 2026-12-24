/**
 * Connector shaping gestures (Miro): drag a white midpoint dot to bend the
 * line there (a new waypoint), drag a blue waypoint to move it, and drag a
 * label to slide it along its line. The preview re-routes through the same
 * router the renderer uses.
 */

import { connectorFractionAt, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import type {
  WhiteboardConnector,
  WhiteboardPoint,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { moveConnectorLabel, setWaypoints } from "./commands-connectors.js";
import type { Gesture, GestureEnv } from "./gesture.js";
import type { Point } from "./hit-test.js";

/** A spec copy with one connector replaced — cheap (connectors array only). */
function withConnector(spec: WhiteboardSpec, next: WhiteboardConnector): WhiteboardSpec {
  return {
    ...spec,
    connectors: (spec.connectors ?? []).map((item) => (item.id === next.id ? next : item))
  };
}

export class BendGesture implements Gesture {
  private readonly waypoints: WhiteboardPoint[];
  private moved = false;

  /** `insert`: a midpoint dot was grabbed — a new waypoint goes in at `index`. */
  constructor(
    private readonly env: GestureEnv,
    private readonly id: string,
    private readonly index: number,
    insert: boolean,
    start: Point
  ) {
    const connector = (env.context.store.state.spec.connectors ?? []).find(
      (item) => item.id === id
    );
    this.waypoints = [...(connector?.waypoints ?? [])];
    if (insert) this.waypoints.splice(index, 0, start);
  }

  update(point: Point, event: PointerEvent): void {
    this.moved = true;
    // Shift lines the bend up with its neighbors' x or y.
    let at = point;
    if (event.shiftKey) {
      const neighbors = [this.waypoints[this.index - 1], this.waypoints[this.index + 1]].filter(
        (p): p is WhiteboardPoint => p !== undefined
      );
      for (const neighbor of neighbors) {
        if (Math.abs(neighbor.x - at.x) < Math.abs(neighbor.y - at.y))
          at = { x: neighbor.x, y: at.y };
        else at = { x: at.x, y: neighbor.y };
      }
    }
    this.waypoints[this.index] = at;
    const spec = this.env.context.store.state.spec;
    const connector = (spec.connectors ?? []).find((item) => item.id === this.id);
    if (!connector) return;
    const preview = withConnector(spec, { ...connector, waypoints: this.waypoints });
    this.env.board.redrawConnectors(preview);
    this.env.overlay.transient.bend = { id: this.id, waypoints: this.waypoints };
  }

  finish(): void {
    if (!this.moved) return;
    this.env.actions.commit(
      setWaypoints(this.env.context.store.state.spec, this.id, this.waypoints),
      { selection: [this.id] }
    );
  }

  cancel(): void {
    this.env.board.redrawConnectors(this.env.context.store.state.spec);
  }
}

export class LabelGesture implements Gesture {
  private at: number | undefined;

  constructor(
    private readonly env: GestureEnv,
    private readonly id: string,
    private readonly index: number
  ) {}

  update(point: Point): void {
    const spec = this.env.context.store.state.spec;
    const connector = (spec.connectors ?? []).find((item) => item.id === this.id);
    const layout = connector ? connectorLayout(spec, connector) : undefined;
    if (!connector || !layout || !connector.labels?.[this.index]) return;
    this.at = connectorFractionAt(layout, point);
    const labels = connector.labels.map((label, index) =>
      index === this.index ? { ...label, at: this.at! } : label
    );
    this.env.board.redrawConnectors(withConnector(spec, { ...connector, labels }));
  }

  finish(): void {
    if (this.at === undefined) return;
    this.env.actions.commit(
      moveConnectorLabel(this.env.context.store.state.spec, this.id, this.index, this.at),
      { selection: [this.id] }
    );
  }

  cancel(): void {
    this.env.board.redrawConnectors(this.env.context.store.state.spec);
  }
}
