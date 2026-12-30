/** The box the person types in: a band with the mode, model and thinking level under the text. */

import {
  Editor,
  Key,
  matchesKey,
  renderFakeCursor,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { band, INSET } from "./grid.js";
import { fit } from "./lines.js";
import { Pointer } from "./pointer.js";
import type { Row } from "./rows.js";
import { paint } from "./theme.js";

const DOWN = "\u001b[B";
const LINE_END = "\u0005";
const PASTE_START = "\u001b[200~";
const PASTE_END = "\u001b[201~";

export interface PromptFacts {
  /** Widest the box gets; it stands in the middle of a wider place. */
  maxWidth(): number;
  /** Shown while nothing is typed. */
  placeholder(): string;
  /** Rows above the text, such as the files that go with the message; `typed`: there is a text. */
  above(width: number, typed: boolean): Row[];
  /** The row under the text. */
  status(): string;
}

export class PromptBox extends Editor {
  /** Set by the owner right after construction; pi-tui's constructor takes no more arguments. */
  facts: PromptFacts = {
    maxWidth: () => Infinity,
    placeholder: () => "",
    above: () => [],
    status: () => ""
  };
  /** Rows drawn above the editor's own first one. */
  private rowsAbove = 0;
  private margin = 0;
  private readonly pointer = new Pointer(() => this.tui.requestRender());

  // The band replaces the editor's rules, but how much text is out of sight stays said.
  protected override renderTopBorder(_width: number, hidden: number): string {
    return hidden > 0 ? paint.muted(` ↑ ${hidden} more`) : "";
  }

  protected override renderBottomBorder(_width: number, hidden: number): string {
    return hidden > 0 ? paint.muted(` ↓ ${hidden} more`) : "";
  }

  override render(place: number): string[] {
    const width = Math.min(place, this.facts.maxWidth());
    this.margin = Math.floor((place - width) / 2);
    const inner = Math.max(1, width - 2 * INSET);
    const typed = this.getText() !== "";
    const above = this.pointer.draw(this.facts.above(inner, typed), inner);
    const [top = "", ...rows] = super.render(inner);
    if (!typed) {
      // The cursor stands on the hint's first letter, where the typed text will start.
      const hint = this.facts.placeholder();
      rows[0] = fit(
        rows[0]!
          .trimEnd()
          .replace(renderFakeCursor(" "), renderFakeCursor(hint.slice(0, 1) || " ")) +
          paint.muted(hint.slice(1)),
        inner
      );
    }
    // The band's edge takes the place of the editor's own top row, unless that says something.
    const head = [...(above.length ? [...above, ""] : []), ...(top ? [top] : [])];
    this.rowsAbove = head.length;
    const margin = " ".repeat(this.margin);
    return band([...head, ...rows, this.facts.status()], width).map((row) => margin + row);
  }

  /** An earlier message comes back with the cursor behind it, where typing goes on. */
  override handleInput(data: string): void {
    const before = this.getText();
    super.handleInput(data);
    if (matchesKey(data, Key.up) && this.getText() !== before) this.moveToEnd();
  }

  /** Puts text in as a paste, so that a long one stands as one marker until it is sent. */
  paste(text: string): void {
    this.handleInput(`${PASTE_START}${text.replaceAll(PASTE_END, "")}${PASTE_END}`);
  }

  private moveToEnd(): void {
    // Down on the last line would leave the recalled message again.
    while (this.getCursor().line < this.getLines().length - 1) super.handleInput(DOWN);
    super.handleInput(LINE_END);
  }

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const x = event.x - this.margin - INSET;
    const width = Math.max(1, event.width - 2 * (this.margin + INSET));
    // The band's edge is the first row.
    const own = event.y > 0 && event.y <= this.rowsAbove;
    if (own) return this.pointer.handle({ ...event, x, width, y: event.y - 1 });
    if (event.type === "move") this.pointer.leave();
    return super.handleMouse({ ...event, x, width, y: event.y - this.rowsAbove });
  }
}
