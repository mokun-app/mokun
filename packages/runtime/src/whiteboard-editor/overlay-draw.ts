/**
 * Drawing primitives for the screen-space overlay: boxes (optionally
 * turned), board-space paths under the camera, and screen polylines.
 */

import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import type { EditorContext } from "./context.js";
import { h } from "./dom.js";
import type { Point } from "./hit-test.js";

const NS = "http://www.w3.org/2000/svg";

/** A screen-space box; `degrees` turns it around its center. */
export function overlayBox(className: string, rect: Rect, pad = 0, degrees = 0): HTMLDivElement {
  return h("div", {
    class: className,
    style: {
      left: `${rect.x - pad}px`,
      top: `${rect.y - pad}px`,
      width: `${rect.width + pad * 2}px`,
      height: `${rect.height + pad * 2}px`,
      ...(degrees ? { transform: `rotate(${degrees}deg)` } : {})
    }
  });
}

/**
 * A board-space path (and filled heads) under the camera transform; stroke
 * width in screen pixels. `at` places a box-local path (a ghost shape);
 * `ghost` draws it dashed and translucent.
 */
export function boardPath(
  context: EditorContext,
  d: string,
  heads: string[],
  color: string,
  width: number,
  at?: Rect,
  ghost = false
): SVGSVGElement {
  const { x, y, zoom } = context.store.state.camera;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute(
    "style",
    `position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none${ghost ? ";opacity:.75" : ""}`
  );
  const group = document.createElementNS(NS, "g");
  group.setAttribute(
    "transform",
    `translate(${x} ${y}) scale(${zoom})${at ? ` translate(${at.x} ${at.y})` : ""}`
  );
  const line = document.createElementNS(NS, "path");
  line.setAttribute("d", d);
  line.setAttribute("fill", at ? "var(--accent-soft)" : "none");
  if (ghost) line.setAttribute("stroke-dasharray", "6 4");
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", String(width));
  line.setAttribute("stroke-linecap", "round");
  line.setAttribute("stroke-linejoin", "round");
  line.setAttribute("vector-effect", "non-scaling-stroke");
  group.append(line);
  for (const head of heads) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", head);
    path.setAttribute("fill", color);
    group.append(path);
  }
  svg.append(group);
  return svg;
}

/** A live stroke in screen space (pen / highlighter preview). */
export function screenPolyline(
  context: EditorContext,
  points: Point[],
  color: string,
  width: number,
  opacity = 1
): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute(
    "style",
    `position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;opacity:${opacity}`
  );
  const path = document.createElementNS(NS, "path");
  const screen = points.map((point) => context.toScreen(point));
  path.setAttribute(
    "d",
    screen.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ")
  );
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", color);
  path.setAttribute("stroke-width", String(width));
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}
