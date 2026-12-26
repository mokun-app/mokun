/**
 * Turn-cycle pack for `run-threshold-calibration.ts`.
 *
 * The gate asks: are two turns with the same tool pattern the same reasoning
 * cycle (bigram Jaccard of their text, `agent/orchestrator/loop-guards.ts`)?
 * A family is one sentence frame with four fills in which the model makes
 * progress (a different failure, symbol, page). Positives are the first fill
 * repeated with the noise a looping model produces (counters and times that
 * tick, two words restated, a clause appended, a retry prefix, other tool
 * arguments); negatives are two different fills of one family. Everything is
 * invented; family ids starting with `h-` belong to the held-out split.
 *
 * Groups that report without scoring (see `TurnCycleRole`): templated series
 * where only one word changes and turns whose tool pattern differs although
 * the text is alike. Scripts written without spaces (ja, zh, th) are scored
 * like the spaced ones.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { TurnCycleInput } from "../../agent/turn/run/turn-cycle-fingerprint.js";
import { HO_FAMILIES, SPLIT_HO, TEMPLATED_HO } from "./packs-turn-cycle-ho.js";
import { TUNE_FAMILIES } from "./packs-turn-cycle-tune.js";
import { TUNE_LANG_FAMILIES } from "./packs-turn-cycle-tune-lang.js";
import { SPLIT_TUNE, TEMPLATED_TUNE } from "./packs-turn-cycle-tune-unscored.js";

export interface TurnFamily {
  id: string;
  ho: boolean;
  lang: string;
  /** Sentence frame with `{slot}` placeholders. */
  frame: string;
  fills: Array<Record<string, string>>;
  call: (fill: Record<string, string>) => { name: string; args: Record<string, unknown> };
  /** Wording swaps that restate the base turn. */
  swaps: Array<[string, string]>;
  clause: string;
  retry: string;
  /** Written without spaces between words (ja, zh, th). */
  unspaced?: boolean;
  /** The tool argument changes in a loop that rephrases the call. */
  varyArgs?: boolean;
  /** A model that restates the task at the start of every turn. */
  preamble?: string;
}

export type TurnCycleKind =
  | "verbatim"
  | "counter"
  | "reword"
  | "restate"
  | "clause"
  | "retry"
  | "args"
  | "progress"
  | "far"
  | "templated"
  | "split"
  | "u-verbatim"
  | "u-counter"
  | "u-reword"
  | "u-clause"
  | "u-retry"
  | "u-args"
  | "u-progress";

/**
 * How a kind is scored. Positives (a loop) must fire and negatives (progress)
 * must not; `altered` a turn restated with several edits, `ambiguous` series
 * that text cannot separate, `split` turns the tool pattern already tells
 * apart.
 */
export type TurnCycleRole = "positive" | "altered" | "negative" | "ambiguous" | "split";

export const KIND_SPEC: Record<TurnCycleKind, { role: TurnCycleRole; positive: boolean }> = {
  verbatim: { role: "positive", positive: true },
  counter: { role: "positive", positive: true },
  reword: { role: "positive", positive: true },
  restate: { role: "altered", positive: true },
  clause: { role: "positive", positive: true },
  retry: { role: "positive", positive: true },
  args: { role: "positive", positive: true },
  progress: { role: "negative", positive: false },
  far: { role: "negative", positive: false },
  templated: { role: "ambiguous", positive: false },
  split: { role: "split", positive: false },
  "u-verbatim": { role: "positive", positive: true },
  "u-counter": { role: "positive", positive: true },
  "u-reword": { role: "positive", positive: true },
  "u-clause": { role: "positive", positive: true },
  "u-retry": { role: "positive", positive: true },
  "u-args": { role: "positive", positive: true },
  "u-progress": { role: "negative", positive: false }
};

export interface TurnCycleCase {
  family: string;
  kind: TurnCycleKind;
  ho: boolean;
  lang: string;
  a: TurnCycleInput;
  b: TurnCycleInput;
}

function render(family: TurnFamily, fillIndex: number): string {
  const body = family.frame.replace(
    /\{(\w+)\}/g,
    (_, slot: string) => family.fills[fillIndex]![slot] ?? ""
  );
  return family.preamble ? `${family.preamble} ${body}` : body;
}

function toolCall(name: string, args: Record<string, unknown>, index: number): ProviderToolCall {
  return {
    id: `${name}-${index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

function turn(
  family: TurnFamily,
  fillIndex: number,
  text: string,
  asContent: boolean
): TurnCycleInput {
  const { name, args } = family.call(family.fills[fillIndex]!);
  const toolCalls = [toolCall(name, args, fillIndex)];
  return asContent ? { content: text, toolCalls } : { reasoningContent: text, toolCalls };
}

/** Every counter and time ticks on, the way a repeated attempt reads. */
function bumpNumbers(text: string): string {
  return text.replace(/\d+/g, (digits) => String(Number(digits) + 1));
}

function swapAll(text: string, pairs: Array<[string, string]>): string {
  return pairs.reduce((out, [from, to]) => out.split(from).join(to), text);
}

function repeats(family: TurnFamily, asContent: boolean): TurnCycleCase[] {
  const prefix = family.unspaced ? "u-" : "";
  const base = render(family, 0);
  const first = turn(family, 0, base, asContent);
  const make = (kind: string, text: string, fillIndex = 0): TurnCycleCase => ({
    family: family.id,
    kind: `${prefix}${kind}` as TurnCycleKind,
    ho: family.ho,
    lang: family.lang,
    a: first,
    b: turn(family, fillIndex, text, asContent)
  });
  const cases = [
    make("verbatim", base),
    make("counter", bumpNumbers(base)),
    make("reword", swapAll(base, family.swaps.slice(0, 1))),
    make("clause", `${base} ${family.clause}`),
    make("retry", `${family.retry} ${base}`)
  ];
  if (!family.unspaced) cases.push(make("restate", swapAll(base, family.swaps)));
  if (family.varyArgs) cases.push(make("args", base, 1));
  return cases;
}

function progress(family: TurnFamily, asContent: boolean, kind?: TurnCycleKind): TurnCycleCase[] {
  const pairs: Array<[number, number, string]> = [
    [0, 1, "progress"],
    [1, 2, "progress"],
    [2, 3, "progress"],
    [0, 3, "far"]
  ];
  return pairs.map(([left, right, name]) => ({
    family: family.id,
    kind: kind ?? ((family.unspaced ? "u-progress" : name) as TurnCycleKind),
    ho: family.ho,
    lang: family.lang,
    a: turn(family, left, render(family, left), asContent),
    b: turn(family, right, render(family, right), asContent)
  }));
}

function build(): TurnCycleCase[] {
  const cases: TurnCycleCase[] = [];
  [...TUNE_FAMILIES, ...TUNE_LANG_FAMILIES, ...HO_FAMILIES].forEach((family, index) => {
    const asContent = index % 2 === 1;
    cases.push(...repeats(family, asContent), ...progress(family, asContent));
  });
  [...TEMPLATED_TUNE, ...TEMPLATED_HO].forEach((family) => {
    cases.push(...progress(family, false, "templated"));
  });
  [...SPLIT_TUNE, ...SPLIT_HO].forEach((family) => {
    cases.push(...progress(family, true, "split"));
  });
  return cases;
}

export const TURN_CYCLE_CASES: TurnCycleCase[] = build();
