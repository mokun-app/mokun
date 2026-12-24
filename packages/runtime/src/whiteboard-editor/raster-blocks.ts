/**
 * Canvas drawing for the structured element kinds (table, task card, emoji
 * sticker) in PNG/PDF export — the same look as WHITEBOARD_BOARD_CSS.
 */

import { WHITEBOARD_FONT_STACK } from "../whiteboard/whiteboard-design.js";
import type { Rect } from "../whiteboard/whiteboard-geometry.js";
import { initials, shortDate } from "../whiteboard/whiteboard-render-elements.js";
import {
  WHITEBOARD_PAGE_HEADER_PX,
  whiteboardPageName
} from "../whiteboard/whiteboard-page-ref.js";
import type { WhiteboardElement } from "../whiteboard/whiteboard-spec-types.js";
import { ellipsizeToWidth, wrapLines } from "../utils/text-segmentation.js";

type G = CanvasRenderingContext2D;

export function roundRect(g: G, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + k, y);
  g.arcTo(x + w, y, x + w, y + h, k);
  g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k);
  g.arcTo(x, y, x + w, y, k);
  g.closePath();
}

/** First lines of `text` that fit `width`, the last one ellipsized when text was cut. */
function clampLines(g: G, text: string, width: number, max: number): string[] {
  const measure = (line: string): number => g.measureText(line).width;
  const lines = text.split("\n").flatMap((paragraph) => wrapLines(paragraph, width, measure));
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = ellipsizeToWidth(kept[max - 1] ?? "", width, measure);
  return kept;
}

function drawTable(g: G, element: Extract<WhiteboardElement, { kind: "table" }>, rect: Rect): void {
  const rows = element.rows.length;
  const cols = element.rows[0]?.length ?? 1;
  const cellWidth = rect.width / cols;
  const cellHeight = rect.height / rows;
  const size = element.fontSize ?? 14;
  g.save();
  roundRect(g, rect.x, rect.y, rect.width, rect.height, 6);
  g.fillStyle = "#ffffff";
  g.fill();
  g.clip();
  if (element.header) {
    g.fillStyle = "#f3eee7";
    g.fillRect(rect.x, rect.y, rect.width, cellHeight);
  }
  g.strokeStyle = "rgba(60,40,20,.16)";
  g.lineWidth = 1;
  for (let col = 1; col < cols; col += 1) {
    g.beginPath();
    g.moveTo(rect.x + col * cellWidth, rect.y);
    g.lineTo(rect.x + col * cellWidth, rect.y + rect.height);
    g.stroke();
  }
  for (let row = 1; row < rows; row += 1) {
    g.beginPath();
    g.moveTo(rect.x, rect.y + row * cellHeight);
    g.lineTo(rect.x + rect.width, rect.y + row * cellHeight);
    g.stroke();
  }
  g.fillStyle = "#2b2622";
  g.textBaseline = "top";
  g.textAlign = "left";
  element.rows.forEach((row, rowIndex) => {
    g.font = `${element.header && rowIndex === 0 ? 650 : 400} ${size}px ${WHITEBOARD_FONT_STACK.sans}`;
    row.forEach((cell, colIndex) => {
      const lines = clampLines(
        g,
        cell,
        cellWidth - 18,
        Math.max(1, Math.floor((cellHeight - 12) / (size * 1.35)))
      );
      lines.forEach((line, lineIndex) =>
        g.fillText(
          line,
          rect.x + colIndex * cellWidth + 9,
          rect.y + rowIndex * cellHeight + 6 + lineIndex * size * 1.35
        )
      );
    });
  });
  g.restore();
  g.strokeStyle = "rgba(60,40,20,.16)";
  roundRect(g, rect.x, rect.y, rect.width, rect.height, 6);
  g.stroke();
}

function drawCard(g: G, element: Extract<WhiteboardElement, { kind: "card" }>, rect: Rect): void {
  g.save();
  g.shadowColor = "rgba(40,24,12,.22)";
  g.shadowBlur = 12;
  g.shadowOffsetY = 4;
  roundRect(g, rect.x, rect.y, rect.width, rect.height, 10);
  g.fillStyle = "#ffffff";
  g.fill();
  g.restore();
  g.save();
  roundRect(g, rect.x, rect.y, rect.width, rect.height, 10);
  g.clip();
  g.fillStyle = element.color;
  g.fillRect(rect.x, rect.y, 5, rect.height);
  g.restore();
  const left = rect.x + 17;
  const width = rect.width - 31;
  g.textBaseline = "top";
  g.textAlign = "left";
  g.fillStyle = "#1f1a16";
  g.font = `650 15px ${WHITEBOARD_FONT_STACK.sans}`;
  const title = clampLines(g, element.title, width, 2);
  title.forEach((line, index) => g.fillText(line, left, rect.y + 12 + index * 19.5));
  let y = rect.y + 12 + title.length * 19.5 + 6;
  if (element.text) {
    g.font = `400 12.5px ${WHITEBOARD_FONT_STACK.sans}`;
    g.fillStyle = "#6a5e53";
    for (const line of clampLines(g, element.text, width, 3)) {
      g.fillText(line, left, y);
      y += 17.5;
    }
  }
  const metaY = rect.y + rect.height - 12 - 24;
  if (element.due) {
    g.font = `600 11.5px ${WHITEBOARD_FONT_STACK.sans}`;
    const label = shortDate(element.due);
    const chip = g.measureText(label).width + 16;
    roundRect(g, left, metaY + 2, chip, 20, 10);
    g.fillStyle = "#f3eee7";
    g.fill();
    g.fillStyle = "#5a4d42";
    g.textBaseline = "middle";
    g.fillText(label, left + 8, metaY + 12);
  }
  if (element.assignee) {
    const cx = rect.x + rect.width - 14 - 12;
    g.beginPath();
    g.arc(cx, metaY + 12, 12, 0, Math.PI * 2);
    g.fillStyle = element.color;
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = `700 10.5px ${WHITEBOARD_FONT_STACK.sans}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(initials(element.assignee), cx, metaY + 12);
  }
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}

function drawEmoji(g: G, element: Extract<WhiteboardElement, { kind: "emoji" }>, rect: Rect): void {
  const size = Math.min(rect.width, rect.height) * 0.8;
  g.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(element.emoji, rect.x + rect.width / 2, rect.y + rect.height / 2);
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}

/** `text` cut with an ellipsis to fit `width` at the current font. */
function fitLine(g: G, text: string, width: number): string {
  if (g.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && g.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** A design page: title strip over its thumbnail (cover, top-aligned), or the hatched "removed" marker. */
export function drawPage(
  g: G,
  element: Extract<WhiteboardElement, { kind: "page" }>,
  rect: Rect,
  picture: HTMLImageElement | undefined
): void {
  const head = WHITEBOARD_PAGE_HEADER_PX;
  g.save();
  roundRect(g, rect.x, rect.y, rect.width, rect.height, 8);
  g.fillStyle = "#ebe7e0";
  g.fill();
  g.clip();
  g.fillStyle = "#f3eee7";
  g.fillRect(rect.x, rect.y, rect.width, head);
  const area = { x: rect.x, y: rect.y + head, width: rect.width, height: rect.height - head };
  if (element.missing) {
    g.fillStyle = "#f6f2ec";
    g.fillRect(area.x, area.y, area.width, area.height);
    g.font = `600 12px ${WHITEBOARD_FONT_STACK.sans}`;
    g.fillStyle = "#8a7d70";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("Page removed", area.x + area.width / 2, area.y + area.height / 2);
  } else if (picture && picture.naturalWidth > 0) {
    const scale = area.width / picture.naturalWidth;
    g.save();
    g.beginPath();
    g.rect(area.x, area.y, area.width, area.height);
    g.clip();
    g.drawImage(picture, area.x, area.y, area.width, picture.naturalHeight * scale);
    g.restore();
  }
  const title = element.title ?? whiteboardPageName(element.page);
  g.font = `600 12px ${WHITEBOARD_FONT_STACK.sans}`;
  g.fillStyle = "#3d342c";
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText(fitLine(g, title, rect.width - 20), rect.x + 10, rect.y + head / 2);
  g.restore();
  g.strokeStyle = "rgba(60,40,20,.16)";
  g.lineWidth = 1;
  roundRect(g, rect.x + 0.5, rect.y + 0.5, rect.width - 1, rect.height - 1, 8);
  g.stroke();
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
}

/** Draw a table, card, or emoji; false for any other kind. */
export function drawBlock(g: G, element: WhiteboardElement, rect: Rect): boolean {
  switch (element.kind) {
    case "table":
      drawTable(g, element, rect);
      return true;
    case "card":
      drawCard(g, element, rect);
      return true;
    case "emoji":
      drawEmoji(g, element, rect);
      return true;
    default:
      return false;
  }
}
