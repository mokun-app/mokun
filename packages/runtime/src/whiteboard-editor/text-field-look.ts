/**
 * How an in-place editing field must look to match the rendered text it
 * replaces (whiteboard-render-elements.ts + WHITEBOARD_BOARD_CSS): the board
 * area it covers, face, line height, tracking, alignment, ink, and whether
 * the text centers vertically and auto-fits (stickies and shapes).
 */

import { WHITEBOARD_FONT_STACK, paperFace, textLook } from "../whiteboard/whiteboard-design.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import { shapeTextBox } from "../whiteboard/whiteboard-shapes.js";
import type {
  WhiteboardElement,
  WhiteboardFont,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";

export interface FieldLook {
  /** Board rect the text lives in. */
  area: Rect;
  /** Stickies and shapes center their text vertically and auto-fit. */
  fixed: boolean;
  family: string;
  lineHeight: number;
  tracking: number;
  align: string;
  color: string;
  /** Degrees the item is turned; the field turns with it around `pivot` (the item's center). */
  rotation: number;
  pivot: { x: number; y: number };
  weight?: string;
}

type Owner = { box: { x: number; y: number } };

export function lookOf(
  spec: WhiteboardSpec,
  owner: Owner,
  element: WhiteboardElement,
  frameFont: WhiteboardFont | undefined
): FieldLook | undefined {
  if (element.kind === "stroke") return undefined;
  const box = {
    x: owner.box.x + element.box.x,
    y: owner.box.y + element.box.y,
    width: element.box.width,
    height: element.box.height
  };
  const rotation = element.rotation ?? 0;
  const pivot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const sans = WHITEBOARD_FONT_STACK.sans;
  switch (element.kind) {
    case "shape": {
      const inner = shapeTextBox(element.shape, box.width, box.height);
      return {
        area: { x: box.x + inner.x, y: box.y + inner.y, width: inner.width, height: inner.height },
        fixed: true,
        family: paperFace(element.font, element.fontSize ?? 16),
        lineHeight: 1.3,
        tracking: 0,
        align: element.align ?? "center",
        color: element.textColor ?? "#1a1a1a",
        rotation,
        pivot
      };
    }
    case "sticky":
      return {
        area: {
          x: box.x + 16,
          y: box.y + 16,
          width: Math.max(8, box.width - 32),
          height: Math.max(8, box.height - 32)
        },
        fixed: true,
        family: paperFace(element.font, element.fontSize),
        lineHeight: 1.35,
        tracking: 0,
        align: element.align ?? "center",
        color: "#2b2622",
        rotation,
        pivot
      };
    case "card":
      // The title line(s) under the card's padding and color stripe.
      return {
        area: {
          x: box.x + 17,
          y: box.y + 12,
          width: Math.max(8, box.width - 31),
          height: Math.max(20, Math.min(60, box.height - 24))
        },
        fixed: false,
        family: sans,
        lineHeight: 1.3,
        tracking: 0,
        align: "left",
        color: "#1f1a16",
        rotation,
        pivot,
        weight: "650"
      };
    case "text": {
      const look = textLook({
        fontSize: element.fontSize,
        ...(spec.board.font ? { boardFont: spec.board.font } : {}),
        ...(frameFont ? { frameFont } : {}),
        ...(element.font ? { font: element.font } : {}),
        ...(element.lineHeight !== undefined ? { lineHeight: element.lineHeight } : {}),
        ...(element.tracking !== undefined ? { tracking: element.tracking } : {}),
        ...(element.align ? { align: element.align } : {})
      });
      return {
        area: box,
        fixed: false,
        family: look.fontFamily,
        lineHeight: look.lineHeight,
        tracking: look.tracking,
        align: look.align,
        color: element.color,
        rotation,
        pivot
      };
    }
    default:
      return undefined;
  }
}

/** A table cell's text area (cell padding as rendered); `pivot` is the table's center. */
export function cellLook(cell: Rect, rotation: number, pivot: { x: number; y: number }): FieldLook {
  return {
    area: {
      x: cell.x + 9,
      y: cell.y + 6,
      width: Math.max(8, cell.width - 18),
      height: Math.max(12, cell.height - 12)
    },
    fixed: false,
    family: WHITEBOARD_FONT_STACK.sans,
    lineHeight: 1.35,
    tracking: 0,
    align: "left",
    color: "#2b2622",
    rotation,
    pivot
  };
}
