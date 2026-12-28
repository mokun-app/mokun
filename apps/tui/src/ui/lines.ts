/** Width-safe line helpers: pi-tui throws on a line wider than its region. */

import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

import { paint } from "./theme.js";

export function fit(line: string, width: number): string {
  return visibleWidth(line) <= width ? line : truncateToWidth(line, Math.max(0, width), "…");
}

export function padTo(line: string, width: number): string {
  const cut = fit(line, width);
  return cut + " ".repeat(Math.max(0, width - visibleWidth(cut)));
}

export function wrap(text: string, width: number, indent = ""): string[] {
  const room = Math.max(1, width - visibleWidth(indent));
  return text
    .split("\n")
    .flatMap((line) => (line ? wrapTextWithAnsi(line, room) : [""]))
    .map((line) => fit(indent + line, width));
}

export function center(line: string, width: number): string {
  const cut = fit(line, width);
  return " ".repeat(Math.floor((width - visibleWidth(cut)) / 2)) + cut;
}

/** Left and right text on one line; the right side gives way first. */
export function spread(left: string, right: string, width: number): string {
  const gap = width - visibleWidth(left) - visibleWidth(right);
  if (gap >= 1) return left + " ".repeat(gap) + right;
  return fit(left, width);
}

/** As `spread`, for a right side that must stay readable: the left one is cut. */
export function spreadKeepingRight(left: string, right: string, width: number): string {
  const room = width - visibleWidth(right) - 1;
  return room > 0 ? spread(fit(left, room), right, width) : fit(right, width);
}

export function compactNumber(value: number): string {
  if (value < 1000) return String(Math.round(value));
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}

export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** A row of a band: the brand's bar, flush with the ground of the text beside it. */
export const bar = (text: string, width: number): string =>
  paint.band(paint.brand("▎") + padTo(`  ${text}`, width - 1));

/** The last columns of plain text. */
export function sliceEnd(text: string, width: number): string {
  const letters = [...text];
  while (letters.length > 0 && visibleWidth(letters.join("")) > width) letters.shift();
  return letters.join("");
}
