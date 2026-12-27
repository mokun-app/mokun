/** The three boxes every view is built from: a list, a reader and a one-line prompt. */

import { Input, Key, matchesKey, type Component, type Focusable } from "@earendil-works/pi-tui";

import { fit, padTo, wrap } from "./lines.js";
import { paint } from "./theme.js";

/** Share of the terminal's rows a box may take; what is lower is cut off. @provenance design */
export const BOX_HEIGHT_SHARE = 0.9;
/** Rows of the lead kept on the smallest terminal. @provenance design */
const LEAD_MIN_ROWS = 3;

export function frame(title: string, body: string[], hint: string, width: number): string[] {
  const inner = width - 4;
  const edge = paint.faint("│");
  const row = (line: string) => `${edge} ${padTo(line, inner)} ${edge}`;
  const head = fit(` ${title} `, width - 4);
  const top = paint.faint("╭─") + paint.accentBold(head);
  const fill = Math.max(0, width - 3 - [...head].length);
  return [
    top + paint.faint("─".repeat(fill) + "╮"),
    ...body.map(row),
    ...(hint ? [row(""), ...wrapHint(hint, inner).map((line) => row(paint.muted(line)))] : []),
    paint.faint(`╰${"─".repeat(width - 2)}╯`)
  ];
}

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

export interface ListItem {
  label: string;
  hint?: string;
  /** Lines under the list for the highlighted row. */
  detail?: string;
  run?: () => void;
}

export interface ListOptions {
  title: string;
  items: ListItem[];
  /** Extra keys acting on the highlighted row, shown in the footer. */
  keys?: Array<{ key: string; label: string; run: (item: ListItem, index: number) => void }>;
  empty?: string;
  lead?: string[];
  /** What escape does, when it is more than closing. */
  escape?: string;
  onCancel: () => void;
}

export class ListPanel implements Component {
  private index = 0;
  private filter = "";
  private leadOffset = 0;
  private leadPage = 0;

  constructor(
    public options: ListOptions,
    private readonly rows: () => number
  ) {}

  invalidate(): void {}

  private visible(): ListItem[] {
    const needle = this.filter.toLowerCase();
    if (!needle) return this.options.items;
    return this.options.items.filter((item) =>
      `${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle)
    );
  }

  handleInput(data: string): void {
    const items = this.visible();
    const current = items[this.index];
    if (matchesKey(data, Key.escape)) return this.options.onCancel();
    if (matchesKey(data, Key.up)) this.index = Math.max(0, this.index - 1);
    else if (matchesKey(data, Key.down)) this.index = Math.min(items.length - 1, this.index + 1);
    else if (matchesKey(data, Key.pageUp)) this.leadOffset -= this.leadPage;
    else if (matchesKey(data, Key.pageDown)) this.leadOffset += this.leadPage;
    else if (matchesKey(data, Key.enter)) current?.run?.();
    else if (matchesKey(data, Key.backspace)) this.filter = this.filter.slice(0, -1);
    else {
      const extra = this.options.keys?.find((entry) => matchesKey(data, entry.key as never));
      if (extra) {
        if (current) extra.run(current, this.options.items.indexOf(current));
      } else if (/^[^\p{Cc}]+$/u.test(data)) {
        this.filter += data;
        this.index = 0;
      }
    }
  }

  /** The lead cut to `room` rows, so that a long one never pushes the choices out of the box. */
  private leadRows(lead: string[], room: number): string[] {
    this.leadPage = Math.max(1, room - 1);
    if (lead.length <= room) return lead;
    this.leadOffset = Math.max(0, Math.min(this.leadOffset, lead.length - this.leadPage));
    const end = this.leadOffset + this.leadPage;
    const place = `── ${this.leadOffset + 1}–${end} of ${lead.length} lines · pgup/pgdn ──`;
    return [...lead.slice(this.leadOffset, end), paint.warning(place)];
  }

  render(width: number): string[] {
    const inner = width - 4;
    const keys = (this.options.keys ?? []).map((entry) => `${entry.key} ${entry.label}`);
    const hint = ["↑↓ select", "⏎ open", ...keys, `esc ${this.options.escape ?? "close"}`].join(
      " · "
    );
    const choices = this.choiceRows(inner);
    // Beside the lead and the choices: two edges, the blank row and the key legend.
    const chrome = 3 + wrapHint(hint, inner).length;
    const room = Math.floor(this.rows() * BOX_HEIGHT_SHARE) - chrome - choices.length;
    const lead = (this.options.lead ?? []).flatMap((line) => wrap(line, inner));
    const body = [...this.leadRows(lead, Math.max(LEAD_MIN_ROWS, room)), ...choices];
    return frame(this.options.title, body, hint, width);
  }

  private choiceRows(inner: number): string[] {
    const items = this.visible();
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    const room = Math.max(3, this.rows() - 12);
    const first = Math.max(0, Math.min(this.index - Math.floor(room / 2), items.length - room));
    const body: string[] = [];
    if (this.filter) body.push(paint.muted(`filter: ${this.filter}`));
    if (!items.length) body.push(paint.muted(this.options.empty ?? "Nothing here"));
    for (const [offset, item] of items.slice(first, first + room).entries()) {
      const active = first + offset === this.index;
      const hint = item.hint ? `  ${paint.muted(item.hint)}` : "";
      body.push(fit(`${active ? paint.accent("›") : " "} ${item.label}${hint}`, inner));
    }
    const detail = items[this.index]?.detail;
    if (detail) body.push("", ...wrap(detail, inner).slice(0, 6).map(paint.muted));
    return body;
  }
}

export class ReaderPanel implements Component {
  private offset = 0;

  constructor(
    private readonly title: string,
    private readonly lines: (width: number) => string[],
    private readonly onClose: () => void,
    private readonly rows: () => number,
    private readonly keys: Array<{ key: string; label: string; run: () => void }> = []
  ) {}

  invalidate(): void {}

  private room(): number {
    return Math.max(5, this.rows() - 8);
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || data === "q") return this.onClose();
    if (matchesKey(data, Key.up)) this.offset -= 1;
    else if (matchesKey(data, Key.down)) this.offset += 1;
    else if (matchesKey(data, Key.pageUp)) this.offset -= this.room();
    else if (matchesKey(data, Key.pageDown) || data === " ") this.offset += this.room();
    else this.keys.find((entry) => matchesKey(data, entry.key as never))?.run();
  }

  render(width: number): string[] {
    const all = this.lines(width - 4);
    this.offset = Math.max(0, Math.min(this.offset, all.length - this.room()));
    const keys = this.keys.map((entry) => `${entry.key} ${entry.label}`);
    const hint = ["↑↓ scroll", ...keys, "esc close"].join(" · ");
    return frame(this.title, all.slice(this.offset, this.offset + this.room()), hint, width);
  }
}

export class PromptPanel implements Component, Focusable {
  private readonly input = new Input();

  constructor(
    private readonly title: string,
    private readonly lead: string[],
    onSubmit: (value: string) => void,
    private readonly onCancel: () => void,
    private readonly secret = false
  ) {
    this.input.onSubmit = onSubmit;
  }

  get focused(): boolean {
    return this.input.focused;
  }

  set focused(value: boolean) {
    this.input.focused = value;
  }

  invalidate(): void {}

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape)) return this.onCancel();
    this.input.handleInput(data);
  }

  render(width: number): string[] {
    const inner = width - 4;
    const field = this.secret
      ? [`> ${"•".repeat(Math.min(inner - 2, this.input.getValue().length))}`]
      : this.input.render(inner);
    const body = [...this.lead.flatMap((line) => wrap(line, inner)), ...field];
    return frame(this.title, body, "⏎ confirm · esc cancel", width);
  }
}
