/** Inserting new items: frames, elements at a board point, and pen strokes. */

import { thinPoints } from "../whiteboard/whiteboard-geometry.js";
import { WHITEBOARD_LIMITS } from "../whiteboard/whiteboard-spec-types.js";
import type { WhiteboardShapeKind, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { editorSession, finalize, ownerAt } from "./commands.js";
import { uid } from "./dom.js";
import type { Point } from "./hit-test.js";

// MARK: insert

export type InsertKind =
  "text" | "sticky" | "shape" | "frame" | "image" | "table" | "card" | "emoji";

export interface InsertRequest {
  kind: InsertKind;
  /** Board point (click) or board rect (drag). */
  at: Point;
  size?: { width: number; height: number } | undefined;
  shape?: WhiteboardShapeKind;
  color?: string;
  text?: string;
  src?: string;
  alt?: string;
}

const DEFAULT_SIZES: Record<Exclude<InsertKind, "frame">, { width: number; height: number }> = {
  text: { width: 260, height: 40 },
  sticky: { width: 200, height: 200 },
  shape: { width: 200, height: 140 },
  image: { width: 320, height: 220 },
  table: { width: 480, height: 132 },
  card: { width: 280, height: 132 },
  emoji: { width: 96, height: 96 }
};

/** Insert at a board point: into the frame there, else as a free board item. */
export function insertItem(
  input: WhiteboardSpec,
  request: InsertRequest
): { spec: WhiteboardSpec; id: string } {
  const session = editorSession(input);
  if (request.kind === "frame") {
    const size = request.size ?? { width: 720, height: 480 };
    const id = uid("frame");
    session.addFrame({ id, x: request.at.x, y: request.at.y, w: size.width, h: size.height });
    return { spec: finalize(session.spec), id };
  }
  const size =
    request.size ??
    (request.kind === "shape" && request.shape === "line"
      ? { width: 200, height: 8 }
      : DEFAULT_SIZES[request.kind]);
  const frame = ownerAt(session.spec, {
    x: request.at.x + size.width / 2,
    y: request.at.y + size.height / 2
  });
  const id = uid("el");
  const base = {
    id,
    x: request.at.x - frame.box.x,
    y: request.at.y - frame.box.y,
    w: size.width,
    h: size.height
  };
  const raw: Record<string, unknown> =
    request.kind === "text"
      ? { ...base, kind: "text", content: request.text ?? "", fontSize: 18 }
      : request.kind === "sticky"
        ? {
            ...base,
            kind: "sticky",
            content: request.text ?? "",
            color: request.color ?? "#fef3bd"
          }
        : request.kind === "image"
          ? {
              ...base,
              kind: "image",
              src: request.src ?? "",
              ...(request.alt ? { alt: request.alt } : {})
            }
          : request.kind === "table"
            ? {
                ...base,
                kind: "table",
                rows: [
                  ["", "", ""],
                  ["", "", ""],
                  ["", "", ""]
                ],
                header: true
              }
            : request.kind === "card"
              ? {
                  ...base,
                  kind: "card",
                  title: request.text ?? "",
                  color: request.color && request.color !== "#ffffff" ? request.color : "#2f6fde"
                }
              : request.kind === "emoji"
                ? { ...base, kind: "emoji", emoji: request.text ?? "👍" }
                : {
                    ...base,
                    kind: "shape",
                    shape: request.shape ?? "roundRect",
                    fill: request.shape === "line" ? "#ffffff" : (request.color ?? "#ffffff"),
                    stroke: "#2b2622",
                    strokeWidth: 2,
                    ...(request.shape === "roundRect" ? { radius: 16 } : {})
                  };
  session.addElement(frame, raw);
  return { spec: finalize(session.spec), id };
}

/** Pen stroke in board points, owned by the frame under its first point (else the board). */
export function insertStroke(
  input: WhiteboardSpec,
  points: Point[],
  color: string,
  width = 3,
  highlight = false
): { spec: WhiteboardSpec; id: string } {
  const session = editorSession(input);
  const frame = ownerAt(session.spec, points[0] ?? { x: 0, y: 0 });
  const id = uid("el");
  session.addElement(frame, {
    id,
    kind: "stroke",
    points: thinPoints(points, WHITEBOARD_LIMITS.strokePoints),
    color,
    width,
    ...(highlight ? { highlight: true } : {})
  });
  return { spec: finalize(session.spec), id };
}
