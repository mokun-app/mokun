/**
 * Bounded shell output that keeps BOTH ends. A test run or build prints its
 * verdict last; keeping only the first N characters dropped exactly the
 * summary ("12 failed", the stack of the last error) on long runs.
 *
 * Offsets are ABSOLUTE positions in everything the task ever emitted
 * (`outputTotalChars`, monotonic), never indices into the bounded display
 * string `output` — once the window overflows, that string is rebuilt as
 * head + marker + rolling tail and its indices shift with every chunk.
 * `readShellOutputWindow` maps an absolute offset onto the head / tail
 * windows; a read that starts in the dropped middle says what was omitted and
 * where the kept tail starts.
 */

import { notifyShellOutput } from "./shell-output-wait.js";

/**
 * Safety cap on what a task keeps in memory, not on what the model reads: the
 * model-facing cut is each read's own `maxChars`. Absolute because the kept
 * window is shared by every reader (model, inspector) and must not change
 * size between two appends of one task.
 * @provenance cap
 */
export const SHELL_OUTPUT_HEAD_CHARS = 120_000;
// @provenance cap
export const SHELL_OUTPUT_TAIL_CHARS = 80_000;

export interface BoundedShellOutput {
  /** Display form: everything, or head + omission marker + latest tail. */
  output: string;
  outputTruncated: boolean;
  /** Present once the window overflowed: first chars, kept verbatim. */
  outputHead?: string;
  /** Present once the window overflowed: the latest chars. */
  outputTail?: string;
  /** Characters dropped between head and tail. */
  outputOmittedChars?: number;
  /** Characters the task emitted in total (absolute end offset). */
  outputTotalChars?: number;
  /** When the last chunk arrived (ms since epoch); absent until the task prints. */
  lastOutputAt?: number;
}

export function omittedMarker(omitted: number): string {
  return `\n…[${omitted.toLocaleString("en-US")} characters omitted — head and tail kept]…\n`;
}

/** Absolute end offset: every character the task has emitted so far. */
export function shellOutputTotalChars(task: BoundedShellOutput): number {
  if (typeof task.outputTotalChars === "number") return task.outputTotalChars;
  if (task.outputHead === undefined) return task.output.length;
  return task.outputHead.length + (task.outputOmittedChars ?? 0) + (task.outputTail?.length ?? 0);
}

/** Append a chunk, keeping head + latest tail once the window is full. */
export function appendBoundedShellOutput(task: BoundedShellOutput, text: string): void {
  if (!text) return;
  task.lastOutputAt = Date.now();
  rollWindow(task, text);
  notifyShellOutput(task);
}

function rollWindow(task: BoundedShellOutput, text: string): void {
  task.outputTotalChars = shellOutputTotalChars(task) + text.length;
  if (task.outputHead === undefined) {
    const total = task.output.length + text.length;
    if (total <= SHELL_OUTPUT_HEAD_CHARS + SHELL_OUTPUT_TAIL_CHARS) {
      task.output += text;
      return;
    }
    const all = task.output + text;
    task.outputHead = all.slice(0, SHELL_OUTPUT_HEAD_CHARS);
    task.outputTail = all.slice(-SHELL_OUTPUT_TAIL_CHARS);
    task.outputOmittedChars = all.length - SHELL_OUTPUT_HEAD_CHARS - SHELL_OUTPUT_TAIL_CHARS;
  } else {
    const tail = (task.outputTail ?? "") + text;
    const overflow = Math.max(0, tail.length - SHELL_OUTPUT_TAIL_CHARS);
    task.outputTail = tail.slice(overflow);
    task.outputOmittedChars = (task.outputOmittedChars ?? 0) + overflow;
  }
  task.outputTruncated = true;
  task.output = `${task.outputHead}${omittedMarker(task.outputOmittedChars ?? 0)}${task.outputTail}`;
}

/** Bound a complete text (file-backed tasks re-read the whole file). */
export function boundShellOutputText(text: string): Required<
  Pick<BoundedShellOutput, "output" | "outputTotalChars">
> &
  Pick<BoundedShellOutput, "outputHead" | "outputTail" | "outputOmittedChars"> & {
    truncated: boolean;
  } {
  if (text.length <= SHELL_OUTPUT_HEAD_CHARS + SHELL_OUTPUT_TAIL_CHARS) {
    return { output: text, truncated: false, outputTotalChars: text.length };
  }
  const omitted = text.length - SHELL_OUTPUT_HEAD_CHARS - SHELL_OUTPUT_TAIL_CHARS;
  const head = text.slice(0, SHELL_OUTPUT_HEAD_CHARS);
  const tail = text.slice(-SHELL_OUTPUT_TAIL_CHARS);
  return {
    output: `${head}${omittedMarker(omitted)}${tail}`,
    truncated: true,
    outputHead: head,
    outputTail: tail,
    outputOmittedChars: omitted,
    outputTotalChars: text.length
  };
}

/** Store a re-read whole text on the task (file-backed transport). */
export function replaceBoundedShellOutput(task: BoundedShellOutput, text: string): void {
  const bounded = boundShellOutputText(text);
  if (bounded.outputTotalChars !== (task.outputTotalChars ?? 0)) task.lastOutputAt = Date.now();
  task.output = bounded.output;
  task.outputTruncated = bounded.truncated;
  task.outputTotalChars = bounded.outputTotalChars;
  if (bounded.truncated) {
    task.outputHead = bounded.outputHead ?? "";
    task.outputTail = bounded.outputTail ?? "";
    task.outputOmittedChars = bounded.outputOmittedChars ?? 0;
  } else {
    delete task.outputHead;
    delete task.outputTail;
    delete task.outputOmittedChars;
  }
}

/** Store a log whose middle was never read: its two ends and its full length. */
export function replaceWindowedShellOutput(
  task: BoundedShellOutput,
  window: { head: string; tail: string; totalChars: number }
): void {
  const omitted = Math.max(0, window.totalChars - window.head.length - window.tail.length);
  if (window.totalChars !== (task.outputTotalChars ?? 0)) task.lastOutputAt = Date.now();
  task.output = `${window.head}${omittedMarker(omitted)}${window.tail}`;
  task.outputTruncated = true;
  task.outputTotalChars = window.totalChars;
  task.outputHead = window.head;
  task.outputTail = window.tail;
  task.outputOmittedChars = omitted;
}

export interface ShellOutputWindowRead {
  /** Text from `offset` up to `nextOffset` (plus an omission note across a gap). */
  text: string;
  /** Effective absolute start (clamped to the emitted range). */
  offset: number;
  /** Absolute offset to pass to the next read. */
  nextOffset: number;
  /** Absolute end of everything emitted so far. */
  totalChars: number;
  /** Absolute range this read skipped because it is no longer kept. */
  omitted?: { from: number; to: number };
  /** Absolute offset where the kept tail begins (truncated output only). */
  tailStartsAt?: number;
}

export function omittedRangeMarker(from: number, to: number): string {
  const fmt = (n: number) => n.toLocaleString("en-US");
  return `\n…[${fmt(to - from)} characters omitted (offsets ${fmt(from)}–${fmt(to)} are no longer kept); output continues at offset ${fmt(to)}]…\n`;
}

/**
 * Read up to `maxChars` kept characters from absolute `offset`. The gap note
 * does not count against `maxChars`; `nextOffset` is always absolute.
 */
export function readShellOutputWindow(
  task: BoundedShellOutput,
  offset: number,
  maxChars = Number.POSITIVE_INFINITY
): ShellOutputWindowRead {
  const totalChars = shellOutputTotalChars(task);
  const start = Math.max(0, Math.min(Math.floor(offset) || 0, totalChars));
  const budget = Math.max(0, maxChars);
  if (task.outputHead === undefined) {
    const text = task.output.slice(start, start + budget);
    return { text, offset: start, nextOffset: start + text.length, totalChars };
  }
  const head = task.outputHead;
  const tail = task.outputTail ?? "";
  const tailStartsAt = totalChars - tail.length;
  const parts: string[] = [];
  let position = start;
  let remaining = budget;
  let omitted: { from: number; to: number } | undefined;
  if (position < head.length) {
    const chunk = head.slice(position, Math.min(head.length, position + remaining));
    parts.push(chunk);
    position += chunk.length;
    remaining -= chunk.length;
  }
  if (remaining > 0 && position >= head.length && position < tailStartsAt) {
    omitted = { from: position, to: tailStartsAt };
    parts.push(omittedRangeMarker(position, tailStartsAt));
    position = tailStartsAt;
  }
  if (remaining > 0 && position >= tailStartsAt) {
    const from = position - tailStartsAt;
    const chunk = tail.slice(from, from + remaining);
    parts.push(chunk);
    position += chunk.length;
  }
  return {
    text: parts.join(""),
    offset: start,
    nextOffset: position,
    totalChars,
    tailStartsAt,
    ...(omitted ? { omitted } : {})
  };
}
