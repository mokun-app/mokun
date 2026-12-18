/**
 * Shape of one language's harness-block table in the display catalog:
 * the stop line of a stopped run and the still-open note of a delivered
 * answer. Each renderer reads the block's stored args and returns its text, or
 * undefined when the args lack what the text needs. The still-open note is
 * words, not text: clients draw it as a card (`open-work-card.ts`).
 */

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
  openWork: OpenWorkWords;
  note: (note: HarnessNote) => string;
}

/** What the still-open card says in one language: its title, the rest counted, one label per item status. */
export interface OpenWorkWords {
  heading: string;
  more: (count: number) => string;
  status: Readonly<Record<OpenWorkStatusWord, string>>;
}

/** Todo statuses plus `unverified` (a check that did not run). */
export type OpenWorkStatusWord =
  | "pending"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "unverified";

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
