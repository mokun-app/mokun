/** A unified diff as terminal lines: numbered, and tinted where the terminal's ground is known. */

import { visibleWidth } from "@earendil-works/pi-tui";

import { fit, padTo, wrap } from "./lines.js";
import { drawsGrounds, paint } from "./theme.js";

/** Whether the two file lines of a block start here; a removed line may look like the first one. */
function opensFile(rows: readonly string[], at: number): boolean {
  return (
    rows[at]!.startsWith("--- ") &&
    rows[at + 1]?.startsWith("+++ ") === true &&
    rows[at + 2]?.startsWith("@@") === true
  );
}

export function isDiff(text: string): boolean {
  const rows = text.split("\n");
  return rows.some((_, at) => opensFile(rows, at));
}

/** The file with its counts, in place of the two lines a patch names it with. */
function fileLine(rows: readonly string[], at: number, width: number): string {
  const [before, after] = [rows[at]!.slice(4), rows[at + 1]!.slice(4)];
  const name = (after === "/dev/null" ? before : after).replace(/^[ab]\//, "");
  let [added, removed] = [0, 0];
  for (let row = at + 2; row < rows.length && !opensFile(rows, row); row += 1) {
    if (rows[row]!.startsWith("+")) added += 1;
    if (rows[row]!.startsWith("-")) removed += 1;
  }
  const counts = [
    added ? paint.success(`+${added}`) : "",
    removed ? paint.danger(`−${removed}`) : ""
  ];
  return fit([paint.bold(name), ...counts.filter(Boolean)].join(" "), width);
}

/** Where a hunk starts in the file before and after, and what git names the place by. */
interface Hunk {
  before: number;
  after: number;
  /** The highest line number either side reaches. */
  end: number;
  place: string;
}

function readHunk(row: string): Hunk | null {
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(row);
  if (!match) return null;
  const [, before, beforeCount = "1", after, afterCount = "1", place = ""] = match;
  const last = (start: string | undefined, count: string) =>
    Number(start) + Math.max(0, Number(count) - 1);
  return {
    before: Number(before),
    after: Number(after),
    end: Math.max(last(before, beforeCount), last(after, afterCount)),
    place
  };
}

/** Numbers the lines of the hunk it is in, in a column as wide as the whole diff needs. */
class Numbering {
  private hunk: Hunk | null = null;
  private readonly columns: number;

  constructor(rows: readonly string[]) {
    const ends = rows.flatMap((row) => readHunk(row)?.end ?? []);
    this.columns = ends.length ? String(Math.max(...ends)).length : 0;
  }

  enter(hunk: Hunk | null): void {
    this.hunk = hunk;
  }

  /** The number in the file before for a removed line, in the file after for any other. */
  next(sign: string): string {
    const { hunk } = this;
    if (!hunk) return " ".repeat(this.columns);
    const number = sign === "-" ? hunk.before : hunk.after;
    if (sign !== "+") hunk.before += 1;
    if (sign !== "-") hunk.after += 1;
    return String(number).padStart(this.columns);
  }
}

const CHANGES = {
  "+": { ink: paint.success, ground: paint.added },
  "-": { ink: paint.danger, ground: paint.removed }
} as const;

/** One line of the file; a long one wraps under itself, since it is what gets approved. */
function lineRows(row: string, number: string, width: number): string[] {
  const sign = row.charAt(0);
  const change = sign === "+" || sign === "-" ? CHANGES[sign] : null;
  const gutter = number ? `${number} ` : "";
  const lead = gutter.length + 2;
  const tinted = change !== null && drawsGrounds();
  return wrap(row.slice(1), Math.max(1, width - lead)).map((text, at) => {
    const mark = change ? change.ink(sign) : " ";
    const front = at ? " ".repeat(lead) : `${paint.muted(gutter)}${mark} `;
    if (tinted) return change.ground(padTo(front + text, width));
    return fit(front + (change ? change.ink(text) : text), width);
  });
}

/** A ruled line naming the place, which is not to be read as a line of the file. */
function placeMarker(place: string, width: number): string {
  const name = fit(place, Math.max(1, width - 6));
  const rest = Math.max(2, width - visibleWidth(name) - 4);
  return `${paint.faint("──")} ${paint.muted(name)} ${paint.faint("─".repeat(rest))}`;
}

/** Lines git puts before a file's own two, which already name it. */
const PREAMBLE = /^(?:diff --git |index [0-9a-f]+\.\.[0-9a-f]+)/;

export function diffLines(diff: string, width: number): string[] {
  const rows = diff.replace(/\n$/, "").split("\n");
  const numbers = new Numbering(rows);
  const shown: string[] = [];
  let hunks = 0;
  for (let at = 0; at < rows.length; at += 1) {
    const row = rows[at]!;
    if (opensFile(rows, at)) {
      if (shown.length && shown.at(-1) !== "") shown.push("");
      shown.push(fileLine(rows, at, width));
      numbers.enter(null);
      hunks = 0;
      at += 1;
    } else if (row.startsWith("@@")) {
      const hunk = readHunk(row);
      numbers.enter(hunk);
      // The numbers say where a hunk is; only a gap between two needs a mark.
      const gap = [hunks ? "⋯" : "", hunk?.place ?? ""].filter(Boolean).join(" ");
      if (gap) shown.push(placeMarker(gap, width));
      hunks += 1;
    } else if (/^[+\- ]/.test(row)) {
      shown.push(...lineRows(row, numbers.next(row.charAt(0)), width));
    } else if (!row) {
      numbers.next(" "); // an empty line whose leading space got lost
      shown.push("");
    } else if (!PREAMBLE.test(row)) {
      shown.push(...wrap(row, width).map(paint.muted));
    }
  }
  return shown;
}
