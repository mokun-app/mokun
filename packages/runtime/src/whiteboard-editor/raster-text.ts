/**
 * Styled text on a canvas: wrap runs into lines and draw them with the
 * renderer's marks, alignment and tracking — PNG/PDF export.
 */

import type { WhiteboardAlign } from "../whiteboard/whiteboard-design.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import {
  listItems,
  markRuns,
  type MarkRun,
  type WhiteboardTextMark
} from "../whiteboard/whiteboard-render-elements.js";
import type { WhiteboardText } from "../whiteboard/whiteboard-spec-types.js";
import { fitUnits, lineBreakUnits } from "../utils/text-segmentation.js";

type G = CanvasRenderingContext2D;

export interface TextStyle {
  size: number;
  color: string;
  family: string;
  lineHeight: number;
  /** Letter spacing in em (the renderer's `tracking`). */
  tracking?: number;
  align: WhiteboardAlign;
  /** Center the block vertically in its rect (paper text). */
  center?: boolean;
}

/** A measured piece of one laid-out line, drawn with its own font. */
export interface TextPiece {
  text: string;
  marks: Set<WhiteboardTextMark["mark"]>;
  font: string;
  width: number;
}

export interface TextLine {
  pieces: TextPiece[];
  width: number;
}

type Measure = Pick<G, "font" | "measureText">;

function runFont(marks: Set<string>, style: TextStyle): string {
  return `${marks.has("italic") ? "italic " : ""}${marks.has("bold") ? "700" : "400"} ${style.size}px ${style.family}`;
}

/** Paragraphs of styled runs, in the renderer's reading of the content (lists get their marker). */
function paragraphs(content: string | WhiteboardText): MarkRun[][] {
  if (typeof content === "string") return content.split("\n").map((text) => [{ text, marks: [] }]);
  if (content.list === "bullet" || content.list === "number") {
    const numbered = content.list === "number";
    return listItems(content).map((item, index) => [
      { text: numbered ? `${index + 1}.  ` : "•  ", marks: [] },
      ...markRuns(item)
    ]);
  }
  const out: MarkRun[][] = [[]];
  for (const run of markRuns(content)) {
    run.text.split("\n").forEach((text, index) => {
      if (index > 0) out.push([]);
      if (text) out[out.length - 1]!.push({ text, marks: run.marks });
    });
  }
  return out;
}

function trimLineEnd(line: TextLine, g: Measure): void {
  while (line.pieces.length > 0) {
    const last = line.pieces[line.pieces.length - 1]!;
    const text = last.text.trimEnd();
    if (text === last.text) return;
    line.width -= last.width;
    if (!text) {
      line.pieces.pop();
      continue;
    }
    g.font = last.font;
    last.text = text;
    last.width = g.measureText(text).width;
    line.width += last.width;
    return;
  }
}

/** Wrap styled runs at the break opportunities of any script into lines of at most `width`, measuring every piece in its own font. */
export function layoutText(
  g: Measure,
  content: string | WhiteboardText,
  width: number,
  style: TextStyle
): TextLine[] {
  const lines: TextLine[] = [];
  for (const paragraph of paragraphs(content)) {
    let line: TextLine = { pieces: [], width: 0 };
    for (const run of paragraph) {
      const marks = new Set(run.marks.map((mark) => mark.mark));
      const font = runFont(marks, style);
      g.font = font;
      const units = fitUnits(lineBreakUnits(run.text), width, (text) => g.measureText(text).width);
      for (const word of units) {
        if (!word) continue;
        const wordWidth = g.measureText(word).width;
        const hasInk = line.pieces.some((piece) => piece.text.trim());
        if (line.width + wordWidth > width && hasInk) {
          trimLineEnd(line, g);
          lines.push(line);
          line = { pieces: [], width: 0 };
          g.font = font;
          const rest = word.trimStart();
          if (!rest) continue;
          const restWidth = rest === word ? wordWidth : g.measureText(rest).width;
          line.pieces.push({ text: rest, marks, font, width: restWidth });
          line.width = restWidth;
          continue;
        }
        const last = line.pieces[line.pieces.length - 1];
        if (last && last.font === font && sameMarks(last.marks, marks)) {
          last.text += word;
          last.width += wordWidth;
        } else {
          line.pieces.push({ text: word, marks, font, width: wordWidth });
        }
        line.width += wordWidth;
      }
    }
    lines.push(line);
  }
  return lines;
}

function sameMarks(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((mark) => b.has(mark));
}

/** Canvas letter spacing where the engine supports it (Chromium, Safari 18+). */
function setTracking(g: G, style: TextStyle): void {
  if ("letterSpacing" in g) g.letterSpacing = `${(style.tracking ?? 0) * style.size}px`;
}

export function drawText(
  g: G,
  content: string | WhiteboardText,
  rect: Rect,
  style: TextStyle
): void {
  g.save();
  setTracking(g, style);
  g.fillStyle = style.color;
  g.textBaseline = "top";
  g.textAlign = "left";
  const wrapped = layoutText(g, content, rect.width, style);
  const step = style.size * style.lineHeight;
  const total = wrapped.length * step;
  let y = style.center ? rect.y + Math.max(0, (rect.height - total) / 2) : rect.y;
  g.beginPath();
  g.rect(rect.x - 2, rect.y - 2, rect.width + 4, rect.height + 4);
  g.clip();
  const rule = Math.max(1, style.size / 14);
  for (const line of wrapped) {
    let x =
      style.align === "center"
        ? rect.x + (rect.width - line.width) / 2
        : style.align === "right"
          ? rect.x + rect.width - line.width
          : rect.x;
    const top = y + (step - style.size) / 2;
    for (const piece of line.pieces) {
      g.font = piece.font;
      g.fillText(piece.text, x, top);
      // Links inherit the text color and are underlined, as on the page.
      if (piece.marks.has("underline") || piece.marks.has("link"))
        g.fillRect(x, top + style.size * 1.05, piece.width, rule);
      if (piece.marks.has("strike")) g.fillRect(x, top + style.size * 0.55, piece.width, rule);
      x += piece.width;
    }
    y += step;
  }
  g.restore();
}
