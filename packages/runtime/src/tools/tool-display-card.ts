import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";

/** A `detail.*` catalog phrase: the only vocabulary a card labels a fact or field with. */
export type DisplayLabelKey = Extract<StepProseKey, `detail.${string}`>;

/** An `outcome.*` catalog phrase: the only vocabulary the collapsed row's result phrase is made of. */
export type DisplayOutcomeKey = Extract<StepProseKey, `outcome.${string}`>;

/** `length`: the value is an array and the fact is how many entries it holds. */
export type DisplayFactFormat =
  | "text"
  | "bytes"
  | "http"
  | "count"
  | "list"
  | "duration_ms"
  | "length";

/** One labelled fact of a result record; the first of `keys` that holds a value supplies it. */
export interface DisplayFactSpec {
  /** Result keys in priority order; a dotted path (`result.count`) reads nested records. */
  keys: readonly string[];
  label: DisplayLabelKey;
  format?: DisplayFactFormat;
}

/** The records a result lists, shown as `StepDetail.list`, or as pass / fail `checks` with `failedWhen`. */
export interface DisplayItemsSpec {
  /** The first key holding an array of records (or strings) supplies the items. */
  keys: readonly string[];
  /** A record's title: the first of these keys it holds. */
  title: readonly string[];
  fields?: readonly { key: string; label: DisplayLabelKey }[];
  /**
   * An item whose value (the first of the `key`s it holds) is one of `equals` failed; the items
   * become checks. `equals` may hold booleans (`success: false`).
   */
  failedWhen?: { key: string | readonly string[]; equals: readonly (string | boolean)[] };
}

/**
 * One counted phrase of the collapsed row (`StepPhrases.outcome`): the first of `keys` that holds a
 * number (`count`) or, with `length`, an array fills the phrase's `{count}`; `lines` counts the
 * non-empty lines of a result that is plain text rather than a record. A spec whose count is 0 is
 * skipped unless it is the only one that found a count.
 */
export interface DisplayOutcomeSpec {
  keys: readonly string[];
  phrase: DisplayOutcomeKey;
  format?: "count" | "length" | "lines";
}

/**
 * How a tool's result is drawn in the expanded row. Declared beside the tool's
 * definition (`<FAMILY>_DISPLAY`, merged by `builtin-tool-display.ts`) and read
 * by `agent/airlock/display-detail.ts`; a tool without a card keeps the generic
 * reading of its result.
 */
export type ToolDisplayCard =
  /** The row already says everything a person reads; no body from the result. */
  | { kind: "none" }
  /** A dedicated builder in `agent/airlock` owns the body. */
  | { kind: "owned" }
  /** The output block is what a program printed, shown verbatim. */
  | { kind: "program" }
  /** The result is plain text read as it is (a file body, a listing). */
  | { kind: "text" }
  | {
      kind: "fields";
      facts?: readonly DisplayFactSpec[];
      items?: DisplayItemsSpec;
      /**
       * Result keys whose value is the output block (`diff`): a string, or an array of strings
       * joined by newlines. A card may declare `items` and `text` for a tool whose result differs
       * per action; a result that carries both shows the text behind the list's raw control.
       */
      text?: readonly string[];
      /**
       * The result phrase at the collapsed row's right edge ("8 results", "2 errors · 1 warning").
       * `"checks"` on a card whose `items` carry `failedWhen` says "5 of 6 passed" from those checks.
       */
      outcome?: readonly DisplayOutcomeSpec[] | "checks";
      /** A result that is one line of plain text (not a record) shows that line, minus a leading `OK:`, as the note. */
      plainNote?: true;
    };

export type ToolDisplayMap = Readonly<Record<string, ToolDisplayCard>>;

/** The cards without parameters of several tools: `toolDisplay({ program: ["shell_exec"] })`. */
export function toolDisplay(
  byKind: Partial<Record<"none" | "owned" | "program" | "text", readonly string[]>>
): ToolDisplayMap {
  const cards: Record<string, ToolDisplayCard> = {};
  for (const [kind, names] of Object.entries(byKind) as Array<
    ["none" | "owned" | "program" | "text", string[]]
  >) {
    for (const name of names) cards[name] = { kind };
  }
  return cards;
}
