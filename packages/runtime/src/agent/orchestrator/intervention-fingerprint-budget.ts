/**
 * Outcome-based intervention budgets.
 *
 * Count-based budgets trip only on stagnant repeats; fingerprint shrink or new
 * subjects resets the counter. QA gate owns the original predicate — re-exported
 * via `tool-progress-classes` as `evaluateInterventionFingerprintProgress`.
 */

import {
  fingerprintBlockerTexts,
  type VerificationBlockerFingerprint
} from "../verification-enablement.js";

export type SubjectSetProgress = "first" | "improved" | "same" | "regressed";

export function evaluateSubjectSetProgress(
  previous: VerificationBlockerFingerprint | null | undefined,
  next: VerificationBlockerFingerprint
): SubjectSetProgress {
  if (!previous?.key) return "first";
  if (next.findingKeys.some((key) => !previous.findingKeys.includes(key))) return "improved";
  return "same";
}

export function fingerprintSubjectSet(
  prefix: string,
  subjects: readonly string[]
): VerificationBlockerFingerprint {
  const unique = [...new Set(subjects.map((s) => s.trim()).filter(Boolean))].sort();
  return fingerprintBlockerTexts(prefix, unique);
}

export function mergeUniqueSubjects(
  existing: readonly string[],
  discovered: readonly string[]
): string[] {
  const seen = new Set(existing);
  const merged = [...existing];
  for (const subject of discovered) {
    const trimmed = subject.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    merged.push(trimmed);
  }
  return merged;
}

/**
 * Next stagnant-budget turn count after an eligible batch.
 * Returns `0` when the streak breaks (non-eligible turn or spawn).
 * Empty subjects: `fail_open` holds the streak (at least 1) — unknown locators
 * are not evidenced rereads, so they neither charge nor reset it. `stagnant` (default) counts them — tsc-only no-mutate
 * batches have no file window but are still the same stall class.
 */
export function nextStagnantBudgetTurns(input: {
  currentTurns: number;
  isEligibleTurn: boolean;
  spawnCallCount: number;
  previousFingerprint: VerificationBlockerFingerprint | null;
  subjects: readonly string[];
  fingerprintPrefix: string;
  emptySubjects?: "fail_open" | "stagnant";
}): { turns: number; fingerprint: VerificationBlockerFingerprint } {
  const fingerprint = fingerprintSubjectSet(input.fingerprintPrefix, input.subjects);
  if (!input.isEligibleTurn || input.spawnCallCount > 0) {
    return { turns: 0, fingerprint };
  }
  if (fingerprint.findingKeys.length === 0 && input.emptySubjects === "fail_open") {
    return { turns: Math.max(1, input.currentTurns), fingerprint };
  }
  const progress = evaluateSubjectSetProgress(input.previousFingerprint, fingerprint);
  if (progress === "improved" || progress === "first") {
    return { turns: 1, fingerprint };
  }
  return { turns: input.currentTurns + 1, fingerprint };
}
