/**
 * Draw a board region onto a canvas straight from the spec — the PNG and PDF
 * exports. Deterministic in every host (no DOM snapshot, no tainted canvas).
 */

import { frameChrome, paperFace } from "../whiteboard/whiteboard-design.js";
import { connectorLabelPoint, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import { paperTextAlign, textElementStyle } from "../whiteboard/whiteboard-render-elements.js";
import { shapePath, shapeTextBox } from "../whiteboard/whiteboard-shapes.js";
import {
  boardOwner,
  ownedElements,
  visibleOwners,
  type ElementOwner
} from "../whiteboard/whiteboard-owners.js";
import {
  type WhiteboardElement,
  type WhiteboardFrame,
  type WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { WHITEBOARD_DEFAULT_TEXT_COLOR } from "../whiteboard/whiteboard-colors.js";
import { drawBlock, drawPage, roundRect } from "./raster-blocks.js";
import { drawText } from "./raster-text.js";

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

function drawSticky(
  g: G,
  element: Extract<WhiteboardElement, { kind: "sticky" }>,
  rect: Rect
): void {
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
}

function drawShape(
  g: G,
  spec: WhiteboardSpec,
  element: Extract<WhiteboardElement, { kind: "shape" }>,
  rect: Rect
): void {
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
      shapePath(element.shape, rect.width, rect.height, element.strokeWidth, element.radius ?? 12)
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
      drawSticky(g, element, rect);
      return;
    case "shape":
      drawShape(g, spec, element, rect);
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
