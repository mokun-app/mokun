/** The mouse over drawn rows: which one it is on, and what a click there does. */

import {
  sliceByColumn,
  stripTerminalSequences,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { padTo } from "./lines.js";
import type { Hit, Row, Spot } from "./rows.js";
import { paint } from "./theme.js";

// There is one mouse: a row it enters takes the mark off the one it left, whoever drew that.
let hovered: string | null = null;

/** The row with the word under the pointer lifted. */
function litSpot(text: string, { from, width }: Spot, room: number): string {
  const word = stripTerminalSequences(sliceByColumn(text, from, width));
  const rest = sliceByColumn(text, from + width, Math.max(0, room - from - width));
  return sliceByColumn(text, 0, from) + paint.accentBold(word) + rest;
}

export class Pointer {
  private rows: readonly Row[] = [];

  constructor(
    private readonly redraw: () => void,
    private readonly beforeClick: () => void = () => {}
  ) {}

  /** The pointer is somewhere else. */
  leave(): void {
    if (hovered === null) return;
    hovered = null;
    this.redraw();
  }

  /** Whether a row with this key is drawn. */
  holds(key: string): boolean {
    return this.rows.some(({ hit }) => hit?.key === key);
  }

  private at({ x, y }: TuiMouseEvent): Hit | undefined {
    const row = this.rows[y];
    return row?.spots?.find(({ from, width }) => x >= from && x < from + width) ?? row?.hit;
  }

  handle(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = this.at(event);
    if (event.type === "move") {
      if (!hit) return void this.leave();
      const render = hovered !== hit.key;
      hovered = hit.key;
      return { handled: true, render };
    }
    if (!hit || event.button !== "left") return undefined;
    if (event.type === "click") {
      this.beforeClick();
      hit.click();
    }
    return event.type === "click" || event.type === "press" ? { handled: true } : undefined;
  }

  /** Remembers what stands where, and lifts the row under the pointer. */
  draw(rows: readonly Row[], width: number): string[] {
    this.rows = rows;
    return rows.map(({ text, hit, spots }) => {
      const spot = spots?.find(({ key }) => key === hovered);
      if (spot) return litSpot(text, spot, width);
      return hit && hit.key === hovered ? paint.band(padTo(text, width)) : text;
    });
  }
}
