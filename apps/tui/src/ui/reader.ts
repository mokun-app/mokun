/** A box to read in: text, or a chat with rows to click, scrolled inside it. */

import {
  Key,
  matchesKey,
  type Component,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { BODY_INSET, frame } from "./frame.js";
import { isTyping } from "./panel.js";

export interface ReaderOptions {
  title: string;
  lines: (width: number) => string[];
  /** Rows that stay above the text while it scrolls. */
  head?: (width: number) => string[];
  keys?: Array<{ key: string; label: string; run: () => void }>;
  /** What escape does, where it is more than closing. */
  escape?: () => string;
  /** Text typed into the box was meant for the prompt and goes here. */
  onType?: (data: string) => void;
  /** Stays at the last line while output arrives, unless the person scrolled up from there. */
  end?: boolean;
  /** Keeps its height however little there is to read yet. */
  steady?: boolean;
  /** The mouse on the text, in its own rows and columns; null once it is anywhere else. */
  pointer?: (event: TuiMouseEvent | null) => TuiMouseEventResult | undefined;
}

/** Rows the frame, the key legend and some of the chat behind take. @provenance design */
const AROUND = 8;
/** Rows of text kept on the smallest terminal. @provenance design */
const MIN_ROWS = 5;

export class ReaderPanel implements Component {
  private offset = 0;
  /** The offset that shows the last line, as last drawn. */
  private last = 0;
  private following: boolean;
  /** Where the text stands in the box, as last drawn. */
  private body = { top: 0, rows: 0 };

  constructor(
    private readonly options: ReaderOptions,
    private readonly onClose: () => void,
    private readonly rows: () => number
  ) {
    this.following = options.end === true;
  }

  invalidate(): void {}

  /** Keeps the lines on screen where they are while something under them opens. */
  hold(): void {
    this.following = false;
  }

  private room(): number {
    return Math.max(MIN_ROWS, this.rows() - AROUND);
  }

  private scroll(by: number): void {
    this.offset = Math.max(0, Math.min(this.offset + by, this.last));
    this.following = this.options.end === true && this.offset === this.last;
  }

  handleInput(data: string): void {
    if (this.options.onType && isTyping(data)) return this.options.onType(data);
    if (matchesKey(data, Key.escape) || data === "q") return this.onClose();
    if (matchesKey(data, Key.up)) this.scroll(-1);
    else if (matchesKey(data, Key.down)) this.scroll(1);
    else if (matchesKey(data, Key.pageUp)) this.scroll(-this.room());
    else if (matchesKey(data, Key.pageDown) || data === " ") this.scroll(this.room());
    else if (matchesKey(data, Key.home)) this.scroll(-this.last);
    else if (matchesKey(data, Key.end)) this.scroll(this.last);
    else this.options.keys?.find((entry) => matchesKey(data, entry.key as never))?.run();
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === "wheel") {
      this.scroll(event.wheelDelta ?? 0);
      return { handled: true, render: true };
    }
    const row = event.y - this.body.top;
    const inside = row >= 0 && row < this.body.rows;
    const own = { ...event, x: event.x - BODY_INSET / 2, y: row + this.offset };
    return this.options.pointer?.(inside ? own : null);
  }

  render(width: number): string[] {
    const { title, lines, head, keys = [], steady, escape } = this.options;
    const inner = width - BODY_INSET;
    const above = head?.(inner) ?? [];
    const room = Math.max(1, this.room() - above.length);
    const all = lines(inner);
    this.last = Math.max(0, all.length - room);
    this.offset = this.following ? this.last : Math.min(this.offset, this.last);
    const shown = all.slice(this.offset, this.offset + room);
    const rest = steady ? Array<string>(room - shown.length).fill("") : [];
    const hint = [
      "↑↓ scroll",
      ...keys.map(({ key, label }) => `${key} ${label}`),
      `esc ${escape?.() ?? "close"}`
    ];
    const drawn = frame(title, [...above, ...shown, ...rest], hint.join(" · "), width);
    this.body = { top: drawn.above + above.length, rows: shown.length };
    return drawn.rows;
  }
}
