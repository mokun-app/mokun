/** The grid of a running chat: where text starts, how wide it runs, and the bands that stand out. */

import type { Component } from "@earendil-works/pi-tui";

import { fit, padTo } from "./lines.js";
import { drawsGrounds, paint } from "./theme.js";

/** Columns between a band's edge and its text; text outside bands starts there too. @provenance design */
export const INSET = 2;
/** Widest the chat gets: lines longer than this are hard to follow. @provenance design */
export const COLUMN_MAX = 108;
/** Columns between the chat and the window or sidebar. @provenance design */
export const EDGE = 2;
/** Columns of the window from which that space doubles. @provenance design */
export const AIRY_COLUMNS = 120;
/** Rows of the window from which blank rows stand above the chat and under the footer. @provenance design */
export const AIRY_ROWS = 28;

const MARGIN = " ".repeat(INSET);

/** Moves a row of the chat to where the text of a band starts. */
export const inset = (row: string): string => (row ? MARGIN + row : row);

/** Rows on a ground of their own with half a row of it above and below; a bar where none is drawn. */
export function band(rows: readonly string[], width: number): string[] {
  if (!drawsGrounds()) {
    return ["", ...rows.map((row) => `${paint.brand("▎")} ${padTo(row, width - INSET)}`), ""];
  }
  return [
    paint.bandEdge("▄".repeat(width)),
    ...rows.map((row) => paint.band(padTo(MARGIN + row, width))),
    paint.bandEdge("▀".repeat(width))
  ];
}

/** A row of a code block across the chat's width: its text starts where the prose does. */
export function codeRow(part: "top" | "line" | "bottom", text: string, width: number): string {
  if (!drawsGrounds())
    return part === "line" ? `${paint.faint("│")} ${fit(text, width - INSET)}` : "";
  if (part === "line") return paint.side(padTo(MARGIN + text, width));
  return paint.sideEdge((part === "top" ? "▄" : "▀").repeat(width));
}

/** Empty space of a given height; its width is the layout's. */
export class Blank implements Component {
  constructor(private readonly rows = 0) {}

  invalidate(): void {}

  render(): string[] {
    return Array<string>(this.rows).fill("");
  }
}

const EDGE_ROW = /^[▄▀]+$/u;

/** Selected text as it was written: without the bands' edges and the chat's own indent. */
export function selectedText(text: string): string {
  const rows = text.split("\n").filter((row) => !EDGE_ROW.test(row.trim()));
  const indented = rows.slice(1).every((row) => !row || row.startsWith(MARGIN));
  if (!indented) return rows.join("\n");
  return rows.map((row) => (row.startsWith(MARGIN) ? row.slice(INSET) : row)).join("\n");
}
