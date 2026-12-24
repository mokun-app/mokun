/**
 * Draw a board region onto a canvas straight from the spec — the PNG and PDF
 * exports. Deterministic in every host (no DOM snapshot, no tainted canvas).
 */

import { frameChrome, paperFace, type WhiteboardAlign } from "../whiteboard/whiteboard-design.js";
import { connectorLabelPoint, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import {
  listItems,
  markRuns,
  paperTextAlign,
  textElementStyle,
  type MarkRun,
  type WhiteboardTextMark
} from "../whiteboard/whiteboard-render-elements.js";
import { shapePath, shapeTextBox } from "../whiteboard/whiteboard-shapes.js";
import { fitUnits, lineBreakUnits } from "../utils/text-segmentation.js";
import {
  boardOwner,
  ownedElements,
  visibleOwners,
  type ElementOwner
} from "../whiteboard/whiteboard-owners.js";
import {
  WHITEBOARD_DEFAULT_TEXT_COLOR,
  type WhiteboardElement,
  type WhiteboardFrame,
  type WhiteboardSpec,
  type WhiteboardText
} from "../whiteboard/whiteboard-spec-types.js";
import { drawBlock, drawPage, roundRect } from "./raster-blocks.js";

type G = CanvasRenderingContext2D;

/** Where a design page's picture is, if the host rendered one. */
export type PagePicture = (page: string, device: string | undefined) => string | undefined;

function loadImages(
  spec: WhiteboardSpec,
  pagePicture?: PagePicture
): Promise<Map<string, HTMLImageElement>> {
  const images = new Map<string, HTMLImageElement>();
  const jobs: Array<Promise<void>> = [];
  for (const { element } of ownedElements(spec)) {
    const src =
      element.kind === "image"
        ? element.src
        : element.kind === "page" && !element.missing
          ? pagePicture?.(element.page, element.device)
          : undefined;
    if (!src) continue;
    jobs.push(
      new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
          images.set(element.id, image);
          resolve();
        };
        image.onerror = () => resolve();
        image.src = src;
      })
    );
  }
  return Promise.all(jobs).then(() => images);
}

function frameFill(spec: WhiteboardSpec, frame: WhiteboardFrame): string {
  for (const id of frame.tweakIds) {
    const tweak = spec.tweaks.find((item) => item.id === id);
    if (tweak?.kind === "color" && typeof tweak.value === "string") return tweak.value;
  }
  return "#ffffff";
}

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

/** `owner` places the element; `frame` (undefined for a free item) supplies its type face. */
function drawElement(
  g: G,
  spec: WhiteboardSpec,
  owner: ElementOwner,
  frame: WhiteboardFrame | undefined,
  element: WhiteboardElement,
  images: Map<string, HTMLImageElement>
): void {
  if (element.kind === "stroke") return;
  const rect = {
    x: owner.box.x + element.box.x,
    y: owner.box.y + element.box.y,
    width: element.box.width,
    height: element.box.height
  };
  // A turned element draws in its own frame, rotated around its center.
  g.save();
  if (element.rotation) {
    g.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
    g.rotate((element.rotation * Math.PI) / 180);
    g.translate(-(rect.x + rect.width / 2), -(rect.y + rect.height / 2));
  }
  if (!drawBlock(g, element, rect)) drawBasic(g, spec, frame, element, rect, images);
  g.restore();
}

function drawBasic(
  g: G,
  spec: WhiteboardSpec,
  frame: WhiteboardFrame | undefined,
  element: Exclude<WhiteboardElement, { kind: "stroke" }>,
  rect: Rect,
  images: Map<string, HTMLImageElement>
): void {
  switch (element.kind) {
    case "text": {
      const style = textElementStyle(spec, frame, element);
      drawText(g, element.content, rect, {
        size: style.fontSize,
        color: style.color,
        family: style.fontFamily,
        lineHeight: style.lineHeight,
        tracking: style.tracking,
        align: style.align
      });
      return;
    }
    case "sticky":
      g.save();
      g.shadowColor = "rgba(40,24,12,.28)";
      g.shadowBlur = 14;
      g.shadowOffsetY = 5;
      g.fillStyle = element.color;
      roundRect(g, rect.x, rect.y, rect.width, rect.height, 6);
      g.fill();
      g.restore();
      drawText(
        g,
        element.content,
        { x: rect.x + 16, y: rect.y + 16, width: rect.width - 32, height: rect.height - 32 },
        {
          size: element.fontSize,
          color: "#2b2622",
          family: paperFace(element.font, element.fontSize),
          lineHeight: 1.35,
          align: paperTextAlign(element.align),
          center: true
        }
      );
      return;
    case "shape":
      g.save();
      if (element.shape === "line") {
        g.strokeStyle = element.stroke;
        g.lineWidth = element.strokeWidth;
        g.lineCap = "round";
        g.beginPath();
        if (rect.width >= rect.height) {
          g.moveTo(rect.x, rect.y + rect.height / 2);
          g.lineTo(rect.x + rect.width, rect.y + rect.height / 2);
        } else {
          g.moveTo(rect.x + rect.width / 2, rect.y);
          g.lineTo(rect.x + rect.width / 2, rect.y + rect.height);
        }
        g.stroke();
      } else {
        const outline = new Path2D(
          shapePath(
            element.shape,
            rect.width,
            rect.height,
            element.strokeWidth,
            element.radius ?? 12
          )
        );
        g.translate(rect.x, rect.y);
        const fill = spec.tweaks.find(
          (tweak) => tweak.id === element.fillTweak && tweak.kind === "color"
        )?.value;
        g.fillStyle = typeof fill === "string" ? fill : element.fill;
        g.fill(outline);
        if (element.strokeWidth > 0) {
          g.strokeStyle = element.stroke;
          g.lineWidth = element.strokeWidth;
          g.lineJoin = "round";
          g.stroke(outline);
        }
      }
      g.restore();
      if (element.shape !== "line" && element.content) {
        const box = shapeTextBox(element.shape, rect.width, rect.height);
        drawText(
          g,
          element.content,
          { x: rect.x + box.x, y: rect.y + box.y, width: box.width, height: box.height },
          {
            size: element.fontSize ?? 16,
            color: element.textColor ?? WHITEBOARD_DEFAULT_TEXT_COLOR,
            family: paperFace(element.font, element.fontSize ?? 16),
            lineHeight: 1.3,
            align: paperTextAlign(element.align),
            center: true
          }
        );
      }
      return;
    case "page":
      drawPage(g, element, rect, images.get(element.id));
      return;
    case "image": {
      const image = images.get(element.id);
      if (!image) return;
      const scale = Math.min(rect.width / image.naturalWidth, rect.height / image.naturalHeight);
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      g.drawImage(image, rect.x + (rect.width - w) / 2, rect.y + (rect.height - h) / 2, w, h);
      return;
    }
  }
}

/** Frame card with the renderer's chrome: its drop layers as canvas shadows, the 1px ring as a stroke. */
export function drawFrameCard(g: G, spec: WhiteboardSpec, frame: WhiteboardFrame): void {
  const chrome = frameChrome({
    ...(spec.board.radius !== undefined ? { boardRadius: spec.board.radius } : {}),
    ...(spec.board.shadow ? { boardShadow: spec.board.shadow } : {}),
    ...(frame.radius !== undefined ? { radius: frame.radius } : {}),
    ...(frame.shadow ? { shadow: frame.shadow } : {})
  });
  const { x, y, width, height } = frame.box;
  g.save();
  g.fillStyle = frameFill(spec, frame);
  for (const layer of chrome.layers.filter((item) => item.blur > 0 || item.y !== 0)) {
    g.save();
    g.shadowColor = layer.color;
    g.shadowBlur = layer.blur;
    g.shadowOffsetY = layer.y;
    roundRect(g, x, y, width, height, chrome.radius);
    g.fill();
    g.restore();
  }
  roundRect(g, x, y, width, height, chrome.radius);
  g.fill();
  for (const ring of chrome.layers.filter(
    (item) => item.blur === 0 && item.y === 0 && item.spread > 0
  )) {
    g.strokeStyle = ring.color;
    g.lineWidth = ring.spread;
    roundRect(
      g,
      x - ring.spread / 2,
      y - ring.spread / 2,
      width + ring.spread,
      height + ring.spread,
      chrome.radius + ring.spread / 2
    );
    g.stroke();
  }
  g.restore();
}

function drawBoard(g: G, spec: WhiteboardSpec, images: Map<string, HTMLImageElement>): void {
  const frames = spec.frames.filter((frame) => !frame.hidden);
  for (const frame of frames) {
    drawFrameCard(g, spec, frame);
    g.font = "600 11px -apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
    g.fillStyle = "#5c4636";
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    g.fillText(frame.name, frame.box.x + 14, frame.box.y - 9);
    for (const element of frame.elements) drawElement(g, spec, frame, frame, element, images);
  }
  // Free board items paint above every frame, as on the live board.
  const board = boardOwner(spec);
  for (const element of board.elements) drawElement(g, spec, board, undefined, element, images);
  for (const owner of visibleOwners(spec)) {
    for (const element of owner.elements) {
      if (element.kind !== "stroke" || element.points.length < 2) continue;
      g.save();
      if (element.highlight) {
        g.globalAlpha = 0.5;
      }
      g.strokeStyle = element.color;
      g.lineWidth = element.width;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.beginPath();
      element.points.forEach((point, index) =>
        index === 0 ? g.moveTo(point.x, point.y) : g.lineTo(point.x, point.y)
      );
      g.stroke();
      g.restore();
    }
  }
  for (const connector of spec.connectors ?? []) {
    const layout = connectorLayout(spec, connector);
    if (!layout) continue;
    const width = connector.width ?? 2;
    g.strokeStyle = connector.color;
    g.fillStyle = connector.color;
    g.lineWidth = width;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.setLineDash(connector.dash ? [width * 3, width * 2.5] : []);
    g.stroke(new Path2D(layout.d));
    g.setLineDash([]);
    g.lineWidth = 1;
    for (const head of layout.heads) {
      const path = new Path2D(head);
      g.fill(path);
      g.stroke(path);
    }
    for (const label of connector.labels ?? []) {
      const at = connectorLabelPoint(layout, label.at);
      g.font = "500 12px -apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 6;
      g.strokeStyle = "#fffdf9";
      g.strokeText(label.text, at.x, at.y);
      g.fillStyle = "#3d342c";
      g.fillText(label.text, at.x, at.y);
      g.textBaseline = "alphabetic";
    }
  }
}

/** Render a board region (default: every visible frame) to a canvas. */
export async function renderRegion(
  spec: WhiteboardSpec,
  options: {
    frameId?: string;
    scale?: number;
    background?: boolean;
    pagePicture?: PagePicture;
  } = {}
): Promise<HTMLCanvasElement> {
  const region = boardBounds(spec, options.frameId ? [options.frameId] : undefined) ?? {
    x: 0,
    y: 0,
    width: 800,
    height: 600
  };
  const pad = 48;
  const area = {
    x: region.x - pad,
    y: region.y - pad,
    width: region.width + pad * 2,
    height: region.height + pad * 2
  };
  const scale = Math.min(options.scale ?? 2, 16_000 / Math.max(area.width, area.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(area.width * scale));
  canvas.height = Math.max(1, Math.round(area.height * scale));
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  const images = await loadImages(spec, options.pagePicture);
  if (options.background !== false) {
    g.fillStyle = spec.board.color;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.scale(scale, scale);
  g.translate(-area.x, -area.y);
  const only: WhiteboardSpec = options.frameId
    ? { ...spec, frames: spec.frames.filter((frame) => frame.id === options.frameId), elements: [] }
    : spec;
  drawBoard(g, only, images);
  return canvas;
}
