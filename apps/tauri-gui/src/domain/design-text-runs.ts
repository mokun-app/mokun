/**
 * Text runs: an element with only inline children (strong, em, span, a, ...) is typed into as one
 * piece but written back run by run, so the inline markup survives. The page agent reports the runs
 * of a pick and of every edit as one string per run; the write names each run's old and new text and
 * the runtime refuses a change that split or merged runs. Pure and tolerant: the agent's data is untrusted.
 */

import { isRecord } from "./is-record.js";

/** One run's old and new text, as `editDesignPage` takes it. */
export interface TextRunEdit {
  from: string;
  to: string;
}

/** The runs a page reported (an array of strings, at least one); undefined for anything else. */
export function readTextRuns(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return value.every((run) => typeof run === "string") ? (value as string[]) : undefined;
}

/** The runs of an agent message record (`style` of a pick, a `textEdited`), if it carries them. */
export function runsOf(message: unknown): string[] | undefined {
  return isRecord(message) ? readTextRuns(message.runs) : undefined;
}

export function sameRuns(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((run, index) => run === b[index]);
}

/**
 * The write of a runs edit: every run paired with its new text, so the runtime can check that the
 * structure is the one it knows. When the user merged or split runs the counts differ and no pairing
 * exists: the whole text goes as one pair, which the runtime refuses with its own wording.
 * Null: nothing changed.
 */
export function textRunEdits(from: readonly string[], to: readonly string[]): TextRunEdit[] | null {
  if (sameRuns(from, to)) return null;
  if (from.length !== to.length) return [{ from: from.join(""), to: to.join("") }];
  return from.map((run, index) => ({ from: run, to: to[index] ?? "" }));
}
