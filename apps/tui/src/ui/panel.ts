/** The three boxes every view is built from: a list, a reader and a one-line prompt. */

import {
  Input,
  Key,
  matchesKey,
  visibleWidth,
  type Component,
  type Focusable,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

import { BODY_INSET, card, frame, type Look } from "./frame.js";
import { fit, padTo, spreadKeepingRight, wrap } from "./lines.js";
import { paint } from "./theme.js";

/** Share of the terminal's rows a box may take; what is lower is cut off. @provenance design */
export const BOX_HEIGHT_SHARE = 0.9;
/** The same for a box in the prompt's place, where the chat above stays in sight. @provenance design */
const DOCK_HEIGHT_SHARE = 0.7;
/** Rows of the lead kept on the smallest terminal. @provenance design */
const LEAD_MIN_ROWS = 3;
/** Most rows the explanation of a row may take. @provenance design */
const DETAIL_MAX_ROWS = 3;
/** Rows of choices kept on the smallest terminal. @provenance design */
const CHOICES_MIN_ROWS = 3;

export interface ListItem {
  label: string;
  hint?: string;
  /** Lines under the list for the highlighted row. */
  detail?: string;
  /** Heading above the first row that names it, while nothing is filtered. */
  section?: string;
  run?: () => void;
  /** What a click does where that is not what enter does, such as ticking. */
  click?: () => void;
  /** Left and right change the row's value in place; `by` is −1 or 1. */
  step?: (by: number) => void;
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
  /** Stands in the prompt's place instead of over the screen. */
  docked?: boolean;
  /** What escape does, when it is more than closing. */
  escape?: string;
  onCancel: () => void;
}

/** One drawn row of the choices, and the item it belongs to. */
interface ChoiceRow {
  text: string;
  item?: ListItem;
}

export class ListPanel implements Component {
  private index = 0;
  private filter = "";
  private leadOffset = 0;
  private leadPage = 0;
  /** Whether part of the lead is out of sight. */
  private leadCut = false;
  /** Rows kept free for explanations: the most any row needed so far at this width. */
  private detailRoom = { width: 0, rows: 0 };

  /** The item each drawn row belongs to. */
  private targets: Array<ListItem | undefined> = [];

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
    else if (matchesKey(data, Key.left)) current?.step?.(-1);
    else if (matchesKey(data, Key.right)) current?.step?.(1);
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

  /** The pointer highlights what it is on, a click takes it, the wheel moves what is longer. */
  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === "wheel") {
      const by = event.wheelDelta ?? 0;
      if (this.leadCut) this.leadOffset += by;
      else this.index += Math.sign(by);
      return { handled: true, render: true };
    }
    const item = this.targets[event.y];
    const at = item ? this.visible().indexOf(item) : -1;
    if (!item || at < 0) return undefined;
    if (event.type === "move") {
      const render = this.index !== at;
      this.index = at;
      return { handled: true, render };
    }
    if (event.button !== "left") return undefined;
    if (event.type === "click") {
      this.index = at;
      (item.click ?? item.run)?.();
    }
    return { handled: true, render: true };
  }

  /** The lead cut to `room` rows, so that a long one never pushes the choices out of the box. */
  private leadRows(lead: string[], room: number): string[] {
    this.leadPage = Math.max(1, room - 1);
    this.leadCut = lead.length > room;
    if (!this.leadCut) return lead;
    this.leadOffset = Math.max(0, Math.min(this.leadOffset, lead.length - this.leadPage));
    const end = this.leadOffset + this.leadPage;
    const place = `── ${this.leadOffset + 1}–${end} of ${lead.length} lines · pgup/pgdn ──`;
    return [...lead.slice(this.leadOffset, end), paint.warning(place)];
  }

  render(width: number): string[] {
    const inner = width - BODY_INSET;
    const keys = (this.options.keys ?? []).map((entry) => `${entry.key} ${entry.label}`);
    const hint = [
      "↑↓ select",
      ...(this.steps() ? ["←→ change"] : []),
      `⏎ ${this.options.enter ?? "open"}`,
      ...keys,
      `esc ${this.options.escape ?? "close"}`
    ].join(" · ");
    const { docked = false } = this.options;
    const look = docked ? card : frame;
    const chrome = look("", [], hint, width).rows.length;
    const share = docked ? DOCK_HEIGHT_SHARE : BOX_HEIGHT_SHARE;
    const most = Math.floor(this.rows() * share) - chrome;
    const hasLead = this.options.lead?.length || this.options.shown;
    const choices = this.choiceRows(inner, most - (hasLead ? LEAD_MIN_ROWS : 0));
    const room = most - choices.length;
    const shown = this.options.shown?.(inner) ?? [];
    const lead = [
      ...(this.options.lead ?? []).flatMap((line) => wrap(line, inner)),
      ...shown,
      ...(shown.length ? [""] : [])
    ];
    const head = this.leadRows(lead, Math.max(LEAD_MIN_ROWS, room));
    const body = [...head, ...choices.map((row) => row.text)];
    // In the edge, so that typing moves no row.
    const title = this.options.title + (this.filter ? ` · ${this.filter}` : "");
    const { rows, above } = look(title, body, hint, width);
    const none = Array<undefined>(above + head.length).fill(undefined);
    this.targets = [...none, ...choices.map((row) => row.item)];
    return rows;
  }

  private steps(): boolean {
    return this.options.items.some((item) => item.step);
  }

  /** The explanation of the highlighted row, in as many rows as the longest one takes. */
  private detailRows(detail: string | undefined, inner: number): string[] {
    const lines = (text: string | undefined) => (text ? wrap(text, inner) : []);
    if (this.detailRoom.width !== inner) this.detailRoom = { width: inner, rows: 0 };
    const most = Math.max(...this.options.items.map((item) => lines(item.detail).length), 0);
    const room = Math.max(this.detailRoom.rows, Math.min(DETAIL_MAX_ROWS, most));
    this.detailRoom.rows = room;
    if (!room) return [];
    const all = lines(detail);
    const shown = all.slice(0, room);
    if (all.length > room) shown[room - 1] = fit(`${shown[room - 1]!.trimEnd()}…`, inner);
    return ["", ...Array.from({ length: room }, (_, at) => paint.muted(shown[at] ?? ""))];
  }

  /** Columns the labels take, so that what explains them starts in one line. */
  private labelRoom(inner: number): number {
    const widths = this.options.items.map((item) => (item.hint ? visibleWidth(item.label) : 0));
    return Math.min(Math.max(0, ...widths), Math.floor(inner / 2));
  }

  private choiceRow(item: ListItem, active: boolean, inner: number): string {
    const mark = active ? paint.accent("›") : " ";
    const label = `${mark} ${active ? paint.bold(item.label) : item.label}`;
    const row = item.hint ? this.withHint(item, label, active, inner) : fit(label, inner);
    if (!active) return row;
    // A card already stands on the raised ground, where only the lower one is told apart.
    const ground = this.options.docked ? paint.side : paint.selected;
    return ground(padTo(row, inner));
  }

  private withHint(item: ListItem, label: string, active: boolean, inner: number): string {
    if (!this.options.columns) {
      return fit(`${padTo(label, this.labelRoom(inner) + 2)}  ${paint.muted(item.hint!)}`, inner);
    }
    // The arrows' room is kept on every row, so that no value moves when they appear.
    const [before, after] = active && item.step ? ["‹ ", " ›"] : ["", this.steps() ? "  " : ""];
    const hint = paint.muted(before + item.hint + after);
    return spreadKeepingRight(label, fit(hint, Math.floor(inner / 2)), inner);
  }

  private choiceRows(inner: number, most: number): ChoiceRow[] {
    const items = this.visible();
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    const { rows, activeRow } = this.sectionedRows(items, inner);
    if (!items.length) rows.push({ text: paint.muted(this.options.empty ?? "Nothing here") });
    const detail = this.detailRows(items[this.index]?.detail, inner).map((text) => ({ text }));
    const room = Math.max(CHOICES_MIN_ROWS, most - detail.length);
    const first = Math.max(0, Math.min(activeRow - Math.floor(room / 2), rows.length - room));
    const body = rows.slice(first, first + room);
    // A narrowed list keeps the height of the whole one.
    const whole = this.filter ? this.sectionedRows(this.options.items, inner, true).rows.length : 0;
    while (body.length < Math.min(room, whole)) body.push({ text: "" });
    return [...body, ...detail];
  }

  private sectionedRows(
    items: ListItem[],
    inner: number,
    headings = !this.filter
  ): { rows: ChoiceRow[]; activeRow: number } {
    const rows: ChoiceRow[] = [];
    let activeRow = 0;
    for (const [at, item] of items.entries()) {
      if (headings && item.section && item.section !== items[at - 1]?.section) {
        if (at > 0) rows.push({ text: "" });
        rows.push({ text: paint.accentBold(fit(item.section, inner)) });
      }
      if (at === this.index) activeRow = rows.length;
      rows.push({ text: this.choiceRow(item, at === this.index, inner), item });
    }
    return { rows, activeRow };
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

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type !== "wheel") return undefined;
    const by = event.wheelDelta ?? 0;
    if (by < 0) this.following = false;
    this.offset += by;
    return { handled: true, render: true };
  }

  render(width: number): string[] {
    const all = this.lines(width - BODY_INSET);
    const last = Math.max(0, all.length - this.room());
    this.offset = this.following ? last : Math.max(0, Math.min(this.offset, last));
    const keys = this.keys.map((entry) => `${entry.key} ${entry.label}`);
    const hint = ["↑↓ scroll", ...keys, "esc close"].join(" · ");
    return frame(this.title, all.slice(this.offset, this.offset + this.room()), hint, width).rows;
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
    initial = "",
    private readonly look: Look = frame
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
    const inner = width - BODY_INSET;
    const field = this.secret
      ? [`> ${"•".repeat(Math.min(inner - 2, this.input.getValue().length))}`]
      : this.input.render(inner);
    const body = [...this.lead.flatMap((line) => wrap(line, inner)), ...field];
    return this.look(this.title, body, "⏎ confirm · esc cancel", width).rows;
  }
}
