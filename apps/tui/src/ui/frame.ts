/** The two looks of a box: framed over the screen, or a card in the prompt's place. */

import { band, INSET } from "./grid.js";
import { fit, padTo } from "./lines.js";
import { paint } from "./theme.js";

export interface Framed {
  rows: string[];
  /** Rows above the body, which place a click in it. */
  above: number;
}

/** Draws a box; its body is `BODY_INSET` columns narrower than the box. */
export type Look = (title: string, body: string[], hint: string, width: number) => Framed;

/** Columns either look keeps around its body. @provenance derived */
export const BODY_INSET = 2 * INSET;

/** Breaks the key legend between entries, never inside one. */
function wrapHint(hint: string, width: number): string[] {
  const lines: string[] = [];
  for (const part of hint.split(" · ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + part.length + 3 <= width) {
      lines[lines.length - 1] = `${last} · ${part}`;
    } else lines.push(part);
  }
  return lines;
}

const legend = (hint: string, width: number): string[] =>
  hint ? ["", ...wrapHint(hint, width).map(paint.muted)] : [];

export const frame: Look = (title, body, hint, width) => {
  const inner = width - BODY_INSET;
  const edge = paint.faint("│");
  const row = (line: string) => `${edge} ${padTo(line, inner)} ${edge}`;
  const head = fit(` ${title} `, inner);
  const fill = Math.max(0, width - 3 - [...head].length);
  const top = paint.faint("╭─") + paint.accentBold(head) + paint.faint(`${"─".repeat(fill)}╮`);
  const bottom = paint.faint(`╰${"─".repeat(width - 2)}╯`);
  return { rows: [top, ...[...body, ...legend(hint, inner)].map(row), bottom], above: 1 };
};

export const card: Look = (title, body, hint, width) => {
  const rows = [paint.accentBold(title), "", ...body, ...legend(hint, width - BODY_INSET)];
  return { rows: band(rows, width), above: 3 };
};
