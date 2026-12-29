/** The box the person types in: a band with the mode, model and thinking level under the text. */

import {
  Editor,
  renderFakeCursor,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { band, INSET } from "./grid.js";
import { fit } from "./lines.js";
import { paint } from "./theme.js";

export interface PromptFacts {
  /** Widest the box gets; it stands in the middle of a wider place. */
  maxWidth(): number;
  /** Shown while nothing is typed. */
  placeholder(): string;
  /** Rows above the text, such as the files that go with the message. */
  above(): string[];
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
    const above = this.facts.above();
    const [top = "", ...rows] = super.render(inner);
    if (!this.getText()) {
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

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const x = event.x - this.margin - INSET;
    const width = Math.max(1, event.width - 2 * (this.margin + INSET));
    return super.handleMouse({ ...event, x, width, y: event.y - this.rowsAbove });
  }
}
