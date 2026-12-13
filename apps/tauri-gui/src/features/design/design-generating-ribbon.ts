/**
 * The page source as the model streams it, painted on the drawing sheet on
 * the sheet's clock: the file name and the characters typed so far, the last
 * lines tinted with palette ink, new text typed out and the rows scrolling up
 * as lines arrive, a caret after the last character. Mirrors Mac
 * `DesignGeneratingSourceRibbon.swift`.
 */

import type { FlowFrame } from "./design-generating-source-flow.js";
import type { Rect } from "./design-generating-outline.js";
import type { TokenKind } from "./design-generating-source-text.js";
import {
  fontStacks,
  radii,
  typeScale,
  withAlpha,
  type ThemePalette
} from "../../ui/theme/tokens.js";
import { roundedRectPath } from "./design-canvas-path.js";

/** One code row (px). Mirrors Mac. @provenance design */
export const ROW_HEIGHT = 15;
/** The file-name header of the panel (px). Mirrors Mac. @provenance design */
const HEADER_HEIGHT = 28;
/** Width of the line-number gutter (px). Mirrors Mac. @provenance design */
const GUTTER = 38;

/** On the sheet's right third, or along its bottom when the sheet is narrow. */
export function ribbonRect(sheet: Rect): Rect {
  const inset = 12;
  if (sheet.width >= 560) {
    const width = sheet.width * 0.34;
    return {
      x: sheet.x + sheet.width - inset - width,
      y: sheet.y + inset,
      width,
      height: sheet.height - inset * 2
    };
  }
  const height = sheet.height * 0.4;
  return {
    x: sheet.x + inset,
    y: sheet.y + sheet.height - inset - height,
    width: sheet.width - inset * 2,
    height
  };
}

/** A file size as the Mac shows it (decimal units: 16 KB). */
export function formatBytes(count: number): string {
  if (count < 1000) return `${count} bytes`;
  const units = ["KB", "MB", "GB"];
  let value = count;
  let unit = -1;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const text = value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, "");
  return `${text} ${units[unit]}`;
}

const mono = (size: number, weight = 400): string => `${weight} ${size}px ${fontStacks.mono}`;

function tokenColor(kind: TokenKind, palette: ThemePalette): string {
  switch (kind) {
    case "tag":
      return palette.accent;
    case "attribute":
    case "text":
      return palette.inkSecondary;
    case "string":
      return palette.ink;
    case "punctuation":
      return palette.inkMuted;
  }
}

export function paintRibbon(
  ctx: CanvasRenderingContext2D,
  args: {
    rect: Rect;
    fileName: string;
    frame: FlowFrame;
    time: number;
    animated: boolean;
    palette: ThemePalette;
  }
): void {
  const { rect, frame, palette } = args;
  ctx.save();
  ctx.globalAlpha *= frame.appear;
  roundedRectPath(ctx, rect, radii.row);
  ctx.fillStyle = withAlpha(palette.panelBackground, 0.98);
  ctx.fill();
  ctx.strokeStyle = palette.borderSoft;
  ctx.lineWidth = 1;
  ctx.stroke();
  paintHeader(ctx, rect, args.fileName, frame.typedChars, palette);
  const codeRect = {
    x: rect.x,
    y: rect.y + HEADER_HEIGHT,
    width: rect.width,
    height: rect.height - HEADER_HEIGHT
  };
  ctx.beginPath();
  ctx.rect(codeRect.x, codeRect.y, codeRect.width, codeRect.height);
  ctx.clip();
  ctx.font = mono(typeScale.badge);
  ctx.textBaseline = "middle";
  const charWidth = ctx.measureText("M").width;
  const bottom = rect.y + rect.height - 8 - ROW_HEIGHT / 2;
  const textX = rect.x + GUTTER + 8;
  for (const row of frame.rows) {
    const y = bottom - row.lift * ROW_HEIGHT;
    if (y <= codeRect.y - ROW_HEIGHT || y >= rect.y + rect.height + ROW_HEIGHT) continue;
    const fade = Math.max(0, Math.min(1, (y - codeRect.y) / (ROW_HEIGHT * 4)));
    ctx.save();
    ctx.globalAlpha *= row.alpha * fade * fade * (3 - 2 * fade);
    ctx.font = mono(typeScale.micro);
    ctx.textAlign = "right";
    ctx.fillStyle = palette.inkMuted;
    ctx.fillText(String(row.number), rect.x + GUTTER, y);
    ctx.font = mono(typeScale.badge);
    ctx.textAlign = "left";
    let x = textX;
    for (const token of row.tokens) {
      ctx.fillStyle = tokenColor(token.kind, palette);
      ctx.fillText(token.text, x, y);
      x += token.text.length * charWidth;
    }
    ctx.restore();
  }
  if (frame.caret) {
    const blink = !args.animated || frame.isTyping || Math.sin(args.time * 5.7) > 0;
    const y = bottom - frame.caret.lift * ROW_HEIGHT;
    ctx.fillStyle = withAlpha(palette.accent, blink ? 1 : 0.15);
    ctx.fillRect(textX + frame.caret.column * charWidth + 1, y - 6, 6, 12);
  }
  ctx.restore();
}

function paintHeader(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  fileName: string,
  typedChars: number,
  palette: ThemePalette
): void {
  const middle = rect.y + HEADER_HEIGHT / 2;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = mono(typeScale.badge, 600);
  ctx.fillStyle = palette.accent;
  ctx.fillText("</>", rect.x + 10, middle);
  ctx.font = mono(typeScale.badge, 500);
  ctx.fillStyle = palette.ink;
  ctx.fillText(fileName, rect.x + 38, middle);
  ctx.font = mono(typeScale.badge);
  ctx.textAlign = "right";
  ctx.fillStyle = palette.inkMuted;
  ctx.fillText(formatBytes(typedChars), rect.x + rect.width - 10, middle);
  ctx.beginPath();
  ctx.moveTo(rect.x, rect.y + HEADER_HEIGHT);
  ctx.lineTo(rect.x + rect.width, rect.y + HEADER_HEIGHT);
  ctx.strokeStyle = palette.borderSoft;
  ctx.lineWidth = 1;
  ctx.stroke();
}
