/**
 * Rows of the steering-echo gates for `run-threshold-calibration.ts`, scored
 * through the production `assessSteeringEcho` (`agent/orchestrator/steering-echo-policy.ts`)
 * against the corpus the armed controls build, wrapped as the harness serves them.
 * No model is involved.
 *
 * `steering-ratio` is the token-overlap share, `steering-span` the share of the
 * answer that quotes control spans, `steering-echo` the verdict of both (score:
 * the larger of the two shares relative to its threshold, so 1 is the line).
 */

import {
  STEERING_SPAN_SHARE,
  STEERING_TOKEN_OVERLAP_SHARE,
  assessSteeringEcho,
  collectSteeringCorpus,
  type SteeringEchoAssessment
} from "../../agent/orchestrator/steering-echo-policy.js";
import { prepareControlInjection } from "../../agent/orchestrator/control-injection.js";
import { truncateTrimmed } from "../../utils/text-utils.js";
import { TOOL_CONTEXT } from "./packs-steering-echo-negatives.js";
import {
  KIND_SPEC,
  STEERING_CASES,
  STEERING_SCENARIOS,
  type SteeringCase
} from "./packs-steering-echo.js";
import type { ProvenanceRow } from "./provenance-rows.js";

function assess(entry: SteeringCase): SteeringEchoAssessment {
  const scenario = STEERING_SCENARIOS.find((candidate) => candidate.id === entry.scenario);
  if (!scenario) throw new Error(`unknown steering scenario ${entry.scenario}`);
  const corpus = collectSteeringCorpus(
    scenario.controls.map((control) => prepareControlInjection(control.text))
  );
  return assessSteeringEcho(entry.answer, corpus, {
    spanOnlyCorpus: TOOL_CONTEXT,
    ...(entry.user ? { userPromptText: entry.user } : {})
  });
}

export function steeringEchoRows(): ProvenanceRow[] {
  const rows: ProvenanceRow[] = [];
  for (const entry of STEERING_CASES) {
    const spec = KIND_SPEC[entry.kind];
    const verdict = assess(entry);
    const positive = spec.role === "positive" || spec.role === "altered" || spec.role === "blind";
    const text = `${entry.label} ${entry.scenario}: ${truncateTrimmed(entry.answer.replace(/\s+/g, " "), 60)}`;
    const base = { text, positive, ho: entry.ho };
    const overlap = verdict.tokenOverlap;
    const echoScore = Math.max(
      (overlap ?? 0) / STEERING_TOKEN_OVERLAP_SHARE,
      verdict.spanShare / STEERING_SPAN_SHARE
    );
    const noted = (fired: boolean) =>
      spec.role === "positive" && !fired
        ? { note: `MISSED kind=${entry.kind}` }
        : spec.role === "negative" && fired
          ? { note: `FALSE-ALARM kind=${entry.label}` }
          : {};
    if (spec.role !== "positive" && spec.role !== "negative") {
      rows.push({
        ...base,
        gate: `steering-echo:${spec.role}`,
        fired: verdict.isMostlyEcho,
        score: echoScore
      });
      continue;
    }
    if (spec.ratio && overlap !== null) {
      const fired = overlap >= STEERING_TOKEN_OVERLAP_SHARE;
      rows.push({ ...base, gate: "steering-ratio", fired, score: overlap, ...noted(fired) });
    }
    if (spec.span) {
      const fired = verdict.spanShare >= STEERING_SPAN_SHARE;
      rows.push({
        ...base,
        gate: "steering-span",
        fired,
        score: verdict.spanShare,
        ...noted(fired)
      });
    }
    rows.push({
      ...base,
      gate: "steering-echo",
      fired: verdict.isMostlyEcho,
      score: echoScore,
      ...noted(verdict.isMostlyEcho)
    });
  }
  return rows;
}
