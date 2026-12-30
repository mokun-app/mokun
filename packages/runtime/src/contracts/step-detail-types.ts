/** What an expanded tool row shows: facts, checks, listed records, verbatim output and failure. */

import type { DisplayPhrase } from "./presentation-types.js";

/**
 * One labelled fact of a tool result. A label or value that is Mokun's own word
 * holds its base-language rendering with the phrase behind it (the wire shows
 * it in the client's language); data (a page title, a check name) has no phrase.
 */
export interface StepDetailFact {
  label: string;
  value: string;
  labelPhrase?: DisplayPhrase;
  valuePhrase?: DisplayPhrase;
}

/**
 * Verbatim output in a monospace block, cut to a preview; `fetchMessageDetails` returns it whole.
 * Clients show it behind a control iff `detail.list` exists or `rawLabel` is set (label =
 * `rawLabel ?? list.rawLabel`); an output with neither is shown directly. They never parse
 * `preview` to build a view of their own.
 */
export interface StepDetailOutput {
  preview: string;
  /** The preview is shorter than the output. */
  truncated: boolean;
  /** The command that produced it (shell tools). */
  command?: string;
  exitCode?: number;
  /** Verbatim data, not something a person reads: the control that reveals it. */
  rawLabel?: string;
  rawLabelPhrase?: DisplayPhrase;
}

/** One record of a listed result: its name and a few readable values (data, never ids). */
export interface StepDetailRecord {
  title: string;
  /** The page this record opens; clients draw the title as a link to it. */
  url?: string;
  /** The page's host without `www.`, shown quietly beside the title. */
  site?: string;
  /** A short excerpt of the page, drawn quietly under the title. */
  snippet?: string;
  /** A label that is Mokun's own word (a display card's) carries its phrase; a result's own key does not. */
  fields?: { label: string; value: string; labelPhrase?: DisplayPhrase }[];
}

/**
 * A result that lists records, read for people (MCP JSON). When present it is
 * the body's default view and `output` is the verbatim text behind `rawLabel`.
 */
export interface StepDetailList {
  records: StepDetailRecord[];
  /** "+3 more" when the result lists more records than shown. */
  moreLabel?: string;
  moreLabelPhrase?: DisplayPhrase;
  /** The control that reveals the verbatim output. */
  rawLabel: string;
  rawLabelPhrase?: DisplayPhrase;
}

/**
 * One check a verifying tool ran, drawn as a pass / fail line. `label` is the
 * check's own name when it has one; `code` marks a label that is a selector or
 * an expression (drawn in monospace). `note` says why a failed check failed,
 * `place` where (`test/tint.test.ts:12`), with the file link that opens it when it
 * names a readable file.
 */
export interface StepDetailCheck {
  label: string;
  passed: boolean;
  code?: boolean;
  note?: string;
  place?: string;
  url?: string;
}

export interface StepDetail {
  /** Labelled facts about the result, from the tool's data. */
  facts?: StepDetailFact[];
  /** The checks a verify run made, failed ones first; of a test run, the failed tests. */
  checks?: StepDetailCheck[];
  list?: StepDetailList;
  /** What a research run found, one line each (the sources' own words). */
  findings?: string[];
  output?: StepDetailOutput;
  /** The human-readable failure text; the light wire cuts it past a cap and sets `failureTruncated`. */
  failure?: string;
  /** Mokun's own wording of a failure that gave no reason; `failure` holds its base rendering. */
  failurePhrase?: DisplayPhrase;
  failureTruncated?: boolean;
  /** Pictures this step read, made or captured: absolute or workspace-relative paths. */
  images?: string[];
}
