/**
 * Rows of the turn-cycle gate for `run-threshold-calibration.ts`, scored
 * through the production comparison (`compareTurnCycles` in
 * `agent/orchestrator/loop-guards.ts`: same tool pattern and bigram Jaccard of
 * the turn text at `TURN_CYCLE_SIMILARITY_THRESHOLD`). No model is involved.
 */

import { compareTurnCycles } from "../../agent/orchestrator/turn-cycle-fingerprint.js";
import { truncateTrimmed } from "../../utils/text-utils.js";
import { KIND_SPEC, TURN_CYCLE_CASES, type TurnCycleCase } from "./packs-turn-cycle.js";
import type { ProvenanceRow } from "./provenance-rows.js";

function turnText(turn: TurnCycleCase["a"]): string {
  return turn.reasoningContent ?? turn.content ?? "";
}

/** Text similarity of two turns, whether or not their tool patterns allow a cycle. */
function similarity(entry: TurnCycleCase): { score: number; fired: boolean } {
  const result = compareTurnCycles(entry.a, entry.b);
  return { score: result?.similarity ?? 0, fired: result?.cycle ?? false };
}

export function turnCycleRows(): ProvenanceRow[] {
  return TURN_CYCLE_CASES.map((entry) => {
    const { role, positive } = KIND_SPEC[entry.kind];
    const { score, fired } = similarity(entry);
    const missed = role === "positive" && !fired;
    const falseAlarm = role === "negative" && fired;
    return {
      gate: role === "positive" || role === "negative" ? "turn-cycle" : `turn-cycle:${role}`,
      text: `${entry.kind} ${entry.lang} ${entry.family}: ${truncateTrimmed(turnText(entry.b), 60)}`,
      positive,
      ho: entry.ho,
      fired,
      score,
      ...(missed ? { note: `MISSED kind=${entry.kind}` } : {}),
      ...(falseAlarm ? { note: `FALSE-ALARM kind=${entry.kind}` } : {})
    };
  });
}
