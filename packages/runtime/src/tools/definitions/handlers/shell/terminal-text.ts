/**
 * Model-facing text of a pseudo-terminal session.
 *
 * A PTY delivers what a terminal would draw: ANSI colour/cursor escapes, OSC
 * titles, `\r` progress redraws, backspaces. The GUI terminal renders those
 * bytes; the model must read the text that ended up on screen. Raw output is
 * kept on the task (offsets, the inspector's xterm) — only what is shown to
 * the model goes through here.
 */

import type { ShellTask } from "./shell-task-manager.js";
import {
  readShellOutputWindow,
  type BoundedShellOutput,
  type ShellOutputWindowRead
} from "./shell-output-window.js";
import { trimTrailing } from "../../../../utils/char-trim.js";

/** One complete escape sequence at the start of a string. */
const SEQUENCE_AT_START_RE =
  /^\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\[[0-?]*[ -/]*[@-~]|[ -/]*[0-Z\\^-~])/;
/** How far back a read looks for a sequence that crosses its start. */
const SEQUENCE_LOOKBACK_CHARS = 32; // @provenance cap
const CONTROL_RE = /[\u0000-\u0007\u000b\u000c\u000e-\u001f\u007f]/;

// Sticky matchers for the sequence that starts at the cursor: OSC (`ESC ] …
// BEL|ST`), CSI (`ESC [ params final`), and every other escape (`ESC` +
// intermediates 0x20–0x2F + one final 0x30–0x7E: `ESC(B`, `ESC=`, `ESC7`).
const OSC_AT = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/y;
const CSI_AT = /\u001b\[([0-?]*)[ -/]*([@-~])/y;
const ESC_AT = /\u001b[ -/]*[0-Z\\^-~]/y;
const DANGLING_AT_END_RE = /^\u001b(?:\[[0-?]*[ -/]*|\][^\u0007\u001b]*|[ -/]*)$/;
/** Alternate-screen switches (xterm 47 / 1047 / 1049): `ESC [ ? n h|l`. */
const ALT_SCREEN_PARAMS = new Set(["?47", "?1047", "?1049"]);
const ALT_SCREEN_SWITCH_RE = /\u001b\[\?(?:47|1047|1049)([hl])/g;
/** The start of such a switch at the end of a chunk. */
const ALT_SCREEN_PARTIAL_RE = /\u001b(?:\[(?:\?\d{0,4})?)?$/;

export interface RenderedTerminal {
  text: string;
  /** A full-screen program (editor, pager, monitor) was entered and not left. */
  fullScreenOpen: boolean;
}

/**
 * Furthest column a cursor move may reach: a corrupt `CSI 999999999 C` must
 * not pad a line with millions of blanks.
 * @provenance cap
 */
const MAX_COLUMN = 4096;

/** The line being drawn: a cursor over cells, as a terminal keeps it. */
class LineBuffer {
  private cells: string[] = [];
  private col = 0;

  put(char: string): void {
    this.padTo(this.col);
    this.cells[this.col] = char;
    this.col += 1;
  }

  private padTo(length: number): void {
    while (this.cells.length < length) this.cells.push(" ");
  }

  move(to: number): void {
    this.col = Math.min(MAX_COLUMN, Math.max(0, to));
  }

  back(): void {
    this.col = Math.max(0, this.col - 1);
  }

  forward(count: number): void {
    this.col = Math.min(MAX_COLUMN, this.col + count);
  }

  /** `CSI n K`: 0 = cursor to end, 1 = start to cursor, 2 = whole line. */
  erase(mode: number): void {
    if (mode === 2) this.cells = [];
    else if (mode === 1)
      for (let i = 0; i <= this.col && i < this.cells.length; i += 1) this.cells[i] = " ";
    else this.cells.length = Math.min(this.cells.length, this.col);
  }

  /** `CSI n X` blanks, `CSI n P` deletes, `CSI n @` inserts blanks at the cursor. */
  edit(kind: "X" | "P" | "@", count: number): void {
    this.padTo(this.col);
    if (kind === "X")
      for (let i = 0; i < count && this.col + i < this.cells.length; i += 1)
        this.cells[this.col + i] = " ";
    else if (kind === "P") this.cells.splice(this.col, count);
    else this.cells.splice(this.col, 0, ...new Array<string>(count).fill(" "));
  }

  /** The line as drawn; blanks after the last character carry nothing. */
  take(): string {
    const line = trimTrailing(this.cells.join(""), " ");
    this.cells = [];
    this.col = 0;
    return line;
  }
}

function sequenceAt(raw: string, at: number): { length: number; csi?: [string, string] } | null {
  OSC_AT.lastIndex = at;
  const osc = OSC_AT.exec(raw);
  if (osc) return { length: osc[0].length };
  CSI_AT.lastIndex = at;
  const csi = CSI_AT.exec(raw);
  if (csi) return { length: csi[0].length, csi: [csi[1] ?? "", csi[2] ?? ""] };
  ESC_AT.lastIndex = at;
  const esc = ESC_AT.exec(raw);
  return esc ? { length: esc[0].length } : null;
}

function applyCsi(line: LineBuffer, params: string, final: string): void {
  const count = Math.max(1, Number.parseInt(params, 10) || 1);
  if (final === "K") line.erase(Number.parseInt(params, 10) || 0);
  else if (final === "C") line.forward(count);
  else if (final === "D") for (let i = 0; i < count; i += 1) line.back();
  else if (final === "G") line.move(count - 1);
  else if (final === "X" || final === "P" || final === "@") line.edit(final, count);
}

/**
 * What a terminal screen shows after `raw`: escape sequences removed, the
 * current line replayed (carriage returns, backspaces, erase-line, cursor
 * moves along the line) and whatever a full-screen program drew between
 * alternate-screen enter and leave dropped.
 */
export function renderTerminal(raw: string, startsFullScreen = false): RenderedTerminal {
  if (!raw) return { text: raw, fullScreenOpen: startsFullScreen };
  const lines: string[] = [];
  const line = new LineBuffer();
  let alternate = startsFullScreen;
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === "\u001b") {
      const sequence = sequenceAt(raw, i);
      if (!sequence) {
        // A sequence cut off at the end of the slice ends the text; a stray ESC is skipped.
        if (DANGLING_AT_END_RE.test(raw.slice(i))) break;
        i += 1;
        continue;
      }
      i += sequence.length;
      const [params, final] = sequence.csi ?? ["", ""];
      if ((final === "h" || final === "l") && ALT_SCREEN_PARAMS.has(params)) {
        alternate = final === "h";
      } else if (!alternate) {
        applyCsi(line, params, final);
      }
      continue;
    }
    const glyph = String.fromCodePoint(raw.codePointAt(i) ?? 0);
    i += glyph.length;
    if (alternate) continue;
    if (glyph === "\n") lines.push(line.take());
    else if (glyph === "\r") line.move(0);
    else if (glyph === "\b") line.back();
    else if (!CONTROL_RE.test(glyph)) line.put(glyph);
  }
  lines.push(line.take());
  return { text: lines.join("\n"), fullScreenOpen: alternate };
}

/**
 * Follows alternate-screen switches across a stream's chunks and answers
 * whether a full-screen program is open. A bounded output window cannot tell:
 * the switch may have rolled out of it.
 */
export function createFullScreenTracker(): (chunk: string) => boolean {
  let open = false;
  let carry = "";
  return (chunk) => {
    const text = carry + chunk;
    for (const match of text.matchAll(ALT_SCREEN_SWITCH_RE)) open = match[1] === "h";
    carry = ALT_SCREEN_PARTIAL_RE.exec(text)?.[0] ?? "";
    return open;
  };
}

/**
 * Whether `tail`, cut out of a longer stream, starts inside a full-screen
 * program: its first switch says which side it started on; without one the
 * state never changed, so it is the state now.
 */
export function startsOnFullScreen(tail: string, openNow: boolean): boolean {
  const [first] = tail.matchAll(ALT_SCREEN_SWITCH_RE);
  return first ? first[1] === "l" : openNow;
}

export function renderTerminalText(raw: string): string {
  return renderTerminal(raw).text;
}

/** The text of `slice` (a piece of `task.output`) as the model should read it. */
export function modelShellText(task: Pick<ShellTask, "transport">, slice: string): string {
  return task.transport === "pty" ? renderTerminalText(slice) : slice;
}

/**
 * Characters at the end of `preceding` that belong to an escape sequence still
 * open at the boundary (0 when the last sequence closed before it).
 */
export function openSequenceTailLength(preceding: string): number {
  const esc = preceding.lastIndexOf("\u001b");
  if (esc < 0) return 0;
  const fragment = preceding.slice(esc);
  return SEQUENCE_AT_START_RE.test(fragment) ? 0 : fragment.length;
}

/**
 * A model-facing read of a task's output from absolute `offset`: for a PTY the
 * start moves back onto a sequence that crosses it, so a page never begins
 * with a stray `[31m`; the text is rendered, offsets stay absolute.
 */
export function readModelShellWindow(
  task: Pick<ShellTask, "transport"> & BoundedShellOutput,
  offset: number,
  maxChars?: number
): ShellOutputWindowRead {
  let start = Math.max(0, Math.floor(offset) || 0);
  if (task.transport === "pty" && start > 0) {
    const lookback = Math.min(SEQUENCE_LOOKBACK_CHARS, start);
    const before = readShellOutputWindow(task, start - lookback, lookback);
    if (!before.omitted && before.nextOffset === start) {
      start -= openSequenceTailLength(before.text);
    }
  }
  const extra = Math.max(0, Math.floor(offset) - start);
  const window = readShellOutputWindow(
    task,
    start,
    maxChars === undefined ? undefined : maxChars + extra
  );
  return { ...window, text: modelShellText(task, window.text) };
}
