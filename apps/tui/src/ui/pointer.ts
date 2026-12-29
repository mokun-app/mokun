/** The mouse over drawn rows: which one it is on, and what a click there does. */

import type { TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";

import { padTo } from "./lines.js";
import type { Row } from "./rows.js";
import { paint } from "./theme.js";

// There is one mouse: a row it enters takes the mark off the one it left, whoever drew that.
let hovered: string | null = null;

export class Pointer {
  private hits: Array<Row["hit"]> = [];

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
    return this.hits.some((hit) => hit?.key === key);
  }

  handle(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = this.hits[event.y];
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
    this.hits = rows.map((row) => row.hit);
    return rows.map(({ text, hit }) =>
      hit && hit.key === hovered ? paint.band(padTo(text, width)) : text
    );
  }
}
