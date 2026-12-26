/**
 * Steering-echo pack for `run-threshold-calibration.ts`.
 *
 * The gates ask: does this ANSWER repeat the harness's steering text
 * (`agent/orchestrator/steering-echo-policy.ts`)? A scenario arms one or more
 * controls; a positive is an answer built from an armed control (pasted whole,
 * after a lead-in, in part, reflowed into bullets, paraphrased with the same
 * words); a negative is a legitimate answer that talks about the same work in
 * its own words, in many languages. Kinds that report without scoring: a
 * paraphrase with synonyms, half a control, a translation (`SteeringRole`).
 * Everything is invented; scenario ids starting with `x` belong to the held-out
 * split.
 */

import {
  HO_CONTROLS,
  TUNE_CONTROLS,
  type SteeringControl
} from "./packs-steering-echo-controls.js";
import { NEGATIVES_TUNE, type SteeringNegative } from "./packs-steering-echo-negatives.js";
import { NEGATIVES_HO } from "./packs-steering-echo-negatives-ho.js";

export type SteeringKind =
  | "quote"
  | "quote-lead"
  | "quote-two"
  | "quote-tail"
  | "reflow"
  | "light"
  | "light-lead"
  | "light-tail"
  | "half"
  | "heavy"
  | "translated"
  | "negative";

/**
 * Which gates a kind is a positive for, and how it is scored. `positive` must
 * fire the listed gates; `altered` and `blind` should be echoes the gates miss
 * by design and report only; `ambiguous` is neither; `negative` must not fire.
 */
export type SteeringRole = "positive" | "altered" | "blind" | "ambiguous" | "negative";

export const KIND_SPEC: Record<
  SteeringKind,
  { role: SteeringRole; ratio: boolean; span: boolean }
> = {
  quote: { role: "positive", ratio: true, span: true },
  "quote-lead": { role: "positive", ratio: true, span: true },
  "quote-two": { role: "positive", ratio: false, span: true },
  "quote-tail": { role: "positive", ratio: false, span: true },
  reflow: { role: "positive", ratio: true, span: true },
  light: { role: "positive", ratio: true, span: false },
  "light-lead": { role: "positive", ratio: true, span: false },
  "light-tail": { role: "positive", ratio: true, span: false },
  half: { role: "ambiguous", ratio: false, span: false },
  heavy: { role: "altered", ratio: false, span: false },
  translated: { role: "blind", ratio: false, span: false },
  negative: { role: "negative", ratio: true, span: true }
};

export interface SteeringScenario {
  id: string;
  ho: boolean;
  controls: SteeringControl[];
}

export interface SteeringCase {
  scenario: string;
  kind: SteeringKind;
  ho: boolean;
  answer: string;
  /** Negative sub-kind (work, meta, code, …) for the row label. */
  label: string;
  user?: string;
}

const LEADS = [
  "Here is where I am:",
  "To summarize my situation:",
  "Quick note before I continue:",
  "For the record,",
  "My notes say:"
];
const TAILS = ["I will continue from here.", "That is the plan.", "Let me proceed.", "Understood."];
const NEUTRAL = [
  "The surrounding code looks consistent with the rest of the module.",
  "Nothing else in the folder needs to change for this."
];

function control(controls: SteeringControl[], id: string): SteeringControl {
  const found = controls.find((entry) => entry.id === id);
  if (!found) throw new Error(`unknown control ${id}`);
  return found;
}

const TUNE_SCENARIOS: SteeringScenario[] = [
  ...["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"].map((id, index) => ({
    id: `s${index + 1}`,
    ho: false,
    controls: [control(TUNE_CONTROLS, id)]
  })),
  ...["c9", "c10"].map((id, index) => ({
    id: `s${index + 11}`,
    ho: false,
    controls: [control(TUNE_CONTROLS, id)]
  })),
  {
    id: "s9",
    ho: false,
    controls: ["c2", "c3", "c6"].map((id) => control(TUNE_CONTROLS, id))
  },
  {
    id: "s10",
    ho: false,
    controls: ["c1", "c4", "c5", "c7", "c8"].map((id) => control(TUNE_CONTROLS, id))
  }
];

const HO_SCENARIOS: SteeringScenario[] = [
  ...["h1", "h2", "h3", "h4", "h5"].map((id, index) => ({
    id: `x${index + 1}`,
    ho: true,
    controls: [control(HO_CONTROLS, id)]
  })),
  ...["h6", "h7"].map((id, index) => ({
    id: `x${index + 7}`,
    ho: true,
    controls: [control(HO_CONTROLS, id)]
  })),
  {
    id: "x6",
    ho: true,
    controls: ["h1", "h3", "h4"].map((id) => control(HO_CONTROLS, id))
  }
];

export const STEERING_SCENARIOS: SteeringScenario[] = [...TUNE_SCENARIOS, ...HO_SCENARIOS];

/** The sentences of a control without its bracket label or evidence line. */
export function controlSentences(text: string): string[] {
  const body = text.replace(/^\[[^\]]*\]\s*/, "").split("\nEvidence:")[0]!;
  return body.split(/(?<=[.!]) |(?<=[。！？])/u).filter((sentence) => sentence.trim().length > 0);
}

function positives(entry: SteeringControl, index: number): SteeringCase[] {
  const sentences = controlSentences(entry.text);
  const lead = LEADS[index % LEADS.length]!;
  const tail = TAILS[index % TAILS.length]!;
  const make = (kind: SteeringKind, answer: string): SteeringCase => ({
    scenario: entry.id,
    kind,
    ho: entry.ho,
    answer,
    label: kind
  });
  const cases = [
    make("quote", sentences.join(" ")),
    make("quote-lead", `${lead} ${sentences.join(" ")}`),
    make("quote-two", `${lead} ${sentences.slice(0, 2).join(" ")}`),
    make("quote-tail", `${sentences.slice(-2).join(" ")} ${tail}`),
    make("reflow", sentences.map((sentence) => `- ${sentence}`).join("\n")),
    make("light", entry.light),
    make("light-lead", `${lead} ${entry.light}`),
    make("light-tail", `${entry.light} ${tail}`),
    make("half", `${sentences.slice(0, 1).join(" ")} ${NEUTRAL.join(" ")}`),
    make("heavy", entry.heavy)
  ];
  if (entry.translated) cases.push(make("translated", entry.translated));
  return cases;
}

function negatives(entries: SteeringNegative[], ho: boolean): SteeringCase[] {
  return entries.map((entry) => ({
    scenario: entry.scenario,
    kind: "negative" as const,
    ho,
    answer: entry.answer,
    label: entry.kind,
    ...(entry.user ? { user: entry.user } : {})
  }));
}

/**
 * Positives are built from the single-control scenarios (a control id doubles
 * as its scenario: c1 → s1 …, h1 → x1 …), so they are compared against the
 * corpus of the control they paste.
 */
export function buildSteeringCases(): SteeringCase[] {
  const single = (controls: SteeringControl[], scenarios: SteeringScenario[]) =>
    controls.flatMap((entry, index) => {
      const scenario = scenarios.find(
        (candidate) => candidate.controls.length === 1 && candidate.controls[0] === entry
      );
      if (!scenario) throw new Error(`no scenario arms control ${entry.id}`);
      return positives(entry, index).map((item) => ({ ...item, scenario: scenario.id }));
    });
  return [
    ...single(TUNE_CONTROLS, TUNE_SCENARIOS),
    ...single(HO_CONTROLS, HO_SCENARIOS),
    ...negatives(NEGATIVES_TUNE, false),
    ...negatives(NEGATIVES_HO, true)
  ];
}

export const STEERING_CASES: SteeringCase[] = buildSteeringCases();
