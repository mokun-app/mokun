/**
 * Shape of one language's harness-block table in the display catalog:
 * the stop line of a stopped run and the still-open note of a delivered
 * answer. Each renderer reads the block's stored args and returns its text, or
 * undefined when the args lack what the text needs.
 */

import type { OpenWorkNote } from "../../done-arbitration.js";
import {
  streamStopCauseOf,
  type HarnessNote,
  type HarnessStopArgs,
  type HarnessStopCode,
  type LiveHarnessStopCode,
  type StreamStopCause
} from "../../harness-stop.js";

export interface HarnessBlockCatalog {
  stop: (code: HarnessStopCode, args: HarnessStopArgs) => string | undefined;
  openWork: (note: OpenWorkNote) => string;
  note: (note: HarnessNote) => string;
}

export type StopLineRenderers = {
  readonly [C in LiveHarnessStopCode]: (args: HarnessStopArgs) => string | undefined;
};

/** A stop renderer over one language's table of live stop lines. */
export function stopLines(table: StopLineRenderers): HarnessBlockCatalog["stop"] {
  return (code, args) =>
    Object.hasOwn(table, code) ? table[code as LiveHarnessStopCode](args) : undefined;
}

/** Renders `template` with the numeric arg `key`, or undefined when it is missing. */
export function withCount(
  args: HarnessStopArgs,
  key: string,
  template: (count: number) => string
): string | undefined {
  const value = args[key];
  return typeof value === "number" ? template(value) : undefined;
}

/** Renders `template` with the numeric args `keys`, or undefined when one is missing. */
export function withCounts<K extends string>(
  args: HarnessStopArgs,
  keys: readonly K[],
  template: (counts: Record<K, number>) => string
): string | undefined {
  const counts = {} as Record<K, number>;
  for (const key of keys) {
    const value = args[key];
    if (typeof value !== "number") return undefined;
    counts[key] = value;
  }
  return template(counts);
}

/** A string arg, or undefined. */
export function stopText(args: HarnessStopArgs, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

/** Renders `template` with the stream cause of a `stream_recovery_exhausted` stop. */
export function withStreamCause(
  args: HarnessStopArgs,
  template: (cause: StreamStopCause) => string
): string | undefined {
  const cause = streamStopCauseOf(args);
  return cause ? template(cause) : undefined;
}

/** A still-open note renderer: heading, one line per todo with its status label, the rest counted. */
export function openWorkLines(words: {
  heading: string;
  more: (count: number) => string;
  status: Readonly<Record<string, string>>;
}): HarnessBlockCatalog["openWork"] {
  return (note) =>
    [
      words.heading,
      ...note.items.map(
        (todo) =>
          `- [${Object.hasOwn(words.status, todo.status) ? words.status[todo.status] : todo.status}] ${todo.content}`
      ),
      note.more > 0 ? `- ${words.more(note.more)}` : ""
    ]
      .filter(Boolean)
      .join("\n");
}
