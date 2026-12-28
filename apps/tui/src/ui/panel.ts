/** The three boxes every view is built from: a list, a reader and a one-line prompt. */

import { Input, Key, matchesKey, type Component, type Focusable } from "@earendil-works/pi-tui";

import { fit, padTo, spreadKeepingRight, wrap } from "./lines.js";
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
  /** Heading above the first row that names it, while nothing is filtered. */
  section?: string;
  run?: () => void;
}

export interface ListOptions {
  title: string;
  items: ListItem[];
  /** Extra keys acting on the highlighted row, shown in the footer. */
  keys?: Array<{ key: string; label: string; run: (item: ListItem, index: number) => void }>;
  empty?: string;
  lead?: string[];
  /** Rows after the lead that wrap or colour themselves, such as a diff. */
  shown?: (width: number) => string[];
  /** Typing narrows the list; off for a question, whose answer must not come from a stray key. */
  filter?: boolean;
  /** Hints stand at the right edge, for rows whose hint is a value rather than an explanation. */
  columns?: boolean;
  /** What enter does. */
  enter?: string;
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

  /** Highlights a row, such as the choice in use. */
  select(index: number): void {
    this.index = Math.max(0, index);
  }

  private visible(): ListItem[] {
    const needle = this.filter.toLowerCase();
    if (!needle) return this.options.items;
    return this.options.items.filter((item) =>
      `${item.section ?? ""} ${item.label} ${item.hint ?? ""}`.toLowerCase().includes(needle)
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
      } else if (this.options.filter !== false && /^[^\p{Cc}]+$/u.test(data)) {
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
    const hint = [
      "↑↓ select",
      `⏎ ${this.options.enter ?? "open"}`,
      ...keys,
      `esc ${this.options.escape ?? "close"}`
    ].join(" · ");
    const choices = this.choiceRows(inner);
    // Beside the lead and the choices: two edges, the blank row and the key legend.
    const chrome = 3 + wrapHint(hint, inner).length;
    const room = Math.floor(this.rows() * BOX_HEIGHT_SHARE) - chrome - choices.length;
    const shown = this.options.shown?.(inner) ?? [];
    const lead = [
      ...(this.options.lead ?? []).flatMap((line) => wrap(line, inner)),
      ...shown,
      ...(shown.length ? [""] : [])
    ];
    const body = [...this.leadRows(lead, Math.max(LEAD_MIN_ROWS, room)), ...choices];
    return frame(this.options.title, body, hint, width);
  }

  private choiceRow(item: ListItem, active: boolean, inner: number): string {
    const label = `${active ? paint.accent("›") : " "} ${active ? paint.bold(item.label) : item.label}`;
    if (!item.hint) return fit(label, inner);
    const hint = paint.muted(item.hint);
    return this.options.columns
      ? spreadKeepingRight(label, fit(hint, Math.floor(inner / 2)), inner)
      : fit(`${label}  ${hint}`, inner);
  }

  private choiceRows(inner: number): string[] {
    const items = this.visible();
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    const rows: string[] = [];
    let activeRow = 0;
    for (const [at, item] of items.entries()) {
      if (!this.filter && item.section && item.section !== items[at - 1]?.section) {
        if (at > 0) rows.push("");
        rows.push(paint.accentBold(fit(item.section, inner)));
      }
      if (at === this.index) activeRow = rows.length;
      rows.push(this.choiceRow(item, at === this.index, inner));
    }
    const room = Math.max(3, this.rows() - 12);
    const first = Math.max(0, Math.min(activeRow - Math.floor(room / 2), rows.length - room));
    const body: string[] = [];
    if (this.filter) body.push(paint.muted(`filter: ${this.filter}`));
    if (!items.length) body.push(paint.muted(this.options.empty ?? "Nothing here"));
    body.push(...rows.slice(first, first + room));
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
    private readonly keys: Array<{ key: string; label: string; run: () => void }> = [],
    /** Stays at the last line while output arrives, until the person scrolls up. */
    private following = false
  ) {}

  invalidate(): void {}

  private room(): number {
    return Math.max(5, this.rows() - 8);
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || data === "q") return this.onClose();
    if (matchesKey(data, Key.up) || matchesKey(data, Key.pageUp)) this.following = false;
    if (matchesKey(data, Key.up)) this.offset -= 1;
    else if (matchesKey(data, Key.down)) this.offset += 1;
    else if (matchesKey(data, Key.pageUp)) this.offset -= this.room();
    else if (matchesKey(data, Key.pageDown) || data === " ") this.offset += this.room();
    else this.keys.find((entry) => matchesKey(data, entry.key as never))?.run();
  }

  render(width: number): string[] {
    const all = this.lines(width - 4);
    const last = Math.max(0, all.length - this.room());
    this.offset = this.following ? last : Math.max(0, Math.min(this.offset, last));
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
    private readonly secret = false,
    initial = ""
  ) {
    this.input.onSubmit = onSubmit;
    if (initial) this.input.setValue(initial);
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
