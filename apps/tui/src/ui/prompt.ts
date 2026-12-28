/** The box the person types in: a tinted band with the mode, model and thinking level under it. */

import {
  Editor,
  renderFakeCursor,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { bar, fit } from "./lines.js";
import { paint } from "./theme.js";

/** Columns the bar and the space beside the text take on each side. @provenance design */
const SIDE = 3;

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
    const inner = Math.max(1, width - 2 * SIDE);
    const above = this.facts.above();
    this.rowsAbove = above.length && above.length + 1;
    const rows = [...super.render(inner)];
    if (!this.getText()) {
      // The cursor stands on the hint's first letter, where the typed text will start.
      const hint = this.facts.placeholder();
      rows[1] = fit(
        rows[1]!
          .trimEnd()
          .replace(renderFakeCursor(" "), renderFakeCursor(hint.slice(0, 1) || " ")) +
          paint.muted(hint.slice(1)),
        inner
      );
    }
    const band = [...(above.length ? ["", ...above] : []), ...rows, this.facts.status(), ""];
    const margin = " ".repeat(this.margin);
    return band.map((row) => margin + bar(row, width));
  }

  override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const x = event.x - this.margin - SIDE;
    const width = Math.max(1, event.width - 2 * (this.margin + SIDE));
    return super.handleMouse({ ...event, x, width, y: event.y - this.rowsAbove });
  }
}
