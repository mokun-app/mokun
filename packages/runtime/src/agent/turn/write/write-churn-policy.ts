/**
 * Write-churn plane — writes that do not converge.
 *
 * The existing budgets all bound one *shape* of stalling: explore-only turns,
 * observe/verify turns without a write, repeated identical tool calls. None of
 * them sees the failure where the agent is busy and productive-looking the
 * whole time — it edits, verifies, reverts, edits something else, reverts that
 * too — because every turn contains a real write and a real verification, so
 * every existing counter resets.
 *
 * One detector: **revert** — a later edit on a path whose (from → to) is the
 * exact inverse of an earlier one, with nothing run in between. Near-zero false
 * positives: the agent undid its own change, so that approach was abandoned by
 * its own judgement. A call that runs the project's code (a shell command, a
 * test or build, a verify) between the two edits makes the first one an
 * experiment — break, check, restore — and the restore is not a revert.
 *
 * "Unverified writes" (N writes without a green check) is deliberately not a
 * detector: in code mode the model cannot call any check that would reset it,
 * so it would fire on every write after the fourth, on edits that all
 * succeeded, telling the model to stop building.
 *
 * Detection only. The caller steers once through the existing recovery budget
 * and `RecoveryMode` — this module owns no steering prose.
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import { createHash } from "node:crypto";

import { BUILTIN_EFFECT_WITHOUT_ROW } from "../../../tools/tool-effects-unrowed.js";
import { resolveToolCallEffects } from "../../../tools/tool-effects.js";
import { isUnchangedWriteResult } from "../../../tools/write-result-contract.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

export interface WriteChurnLedger {
  /** Directed edit hash per path → observation count when that edit landed. */
  readonly editsByPath: Map<string, Map<string, number>>;
  /** Calls that ran project code so far (`callRunsProjectCode`). */
  observations: number;
  /** Paths that were reverted at least once, in first-seen order. */
  readonly revertedPaths: Set<string>;
}

export function createWriteChurnLedger(): WriteChurnLedger {
  return {
    editsByPath: new Map(),
    observations: 0,
    revertedPaths: new Set()
  };
}

export interface ChurnWriteAttempt {
  path: string;
  /** Replaced text, when the tool expresses the edit as a directed replacement. */
  oldString?: string | undefined;
  /** Replacement text. */
  newString?: string | undefined;
}

export type ChurnVerdict =
  { kind: "none" } | { kind: "revert"; path: string; revertedPaths: string[] };

/** The call executes project code, so the file state before it was observed, not merely written. */
export function callRunsProjectCode(toolName: string, argumentsJson: string): boolean {
  if (BUILTIN_EFFECT_WITHOUT_ROW[toolName] === "runsProjectCode") return true;
  const effects = resolveToolCallEffects(toolName, argumentsJson);
  return effects?.shellWrites === true || effects?.executesCode === true;
}

/** Stable hash of a directed edit; whole-file replaces make raw strings large. */
function directedEditHash(from: string, to: string): string {
  return createHash("sha1").update(from).update("\0").update(to).digest("hex");
}

/**
 * A write that changed nothing, whichever tool made it: a diff that landed 0
 * additions and 0 deletions (the replace family), or a handler-owned write
 * that reports `unchanged: true` (a renderer handed the spec the file already
 * held — `tools/tool-effects.ts`). Callers must not treat it as verified
 * progress, recovery-clear, churn, or a workspace mutation: an identical write
 * repeated is exactly what the repetition guard must keep seeing.
 */
export function isNoopWriteResult(content: string): boolean {
  if (isUnchangedWriteResult(content)) return true;
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(leadingJsonText(trimmed)) as {
      additions?: unknown;
      deletions?: unknown;
    };
    return parsed.additions === 0 && parsed.deletions === 0;
  } catch (error) {
    noteSuppressedError("write-churn-policy.isNoopWriteResult", error, "probe");
    return false;
  }
}

/**
 * Exact strings only. Normalizing whitespace here would collapse edits that
 * differ solely by indentation into false reverts — in source that is a real
 * change, not a round trip.
 */
export function editHashes(
  attempt: ChurnWriteAttempt
): { forward: string; inverse: string } | undefined {
  const { oldString, newString } = attempt;
  if (typeof oldString !== "string" || typeof newString !== "string") return undefined;
  if (oldString === newString) return undefined;
  return {
    forward: directedEditHash(oldString, newString),
    inverse: directedEditHash(newString, oldString)
  };
}

/** Record one successful write and report whether it reverted an earlier edit. */
export function recordWriteForChurn(
  ledger: WriteChurnLedger,
  attempt: ChurnWriteAttempt
): ChurnVerdict {
  const hashes = editHashes(attempt);
  // First touch of a path with no directed old/new pair is a create or append.
  // Counting those exhausted recovery on a greenfield file set before verify ran.
  if (!hashes && !ledger.editsByPath.has(attempt.path)) {
    ledger.editsByPath.set(attempt.path, new Map());
    return { kind: "none" };
  }
  if (hashes) {
    const seen = ledger.editsByPath.get(attempt.path) ?? new Map<string, number>();
    const isRevert = seen.get(hashes.inverse) === ledger.observations;
    seen.set(hashes.forward, ledger.observations);
    ledger.editsByPath.set(attempt.path, seen);
    if (isRevert) {
      ledger.revertedPaths.add(attempt.path);
      return {
        kind: "revert",
        path: attempt.path,
        revertedPaths: [...ledger.revertedPaths]
      };
    }
  }
  return { kind: "none" };
}

export function formatChurnEvidence(verdict: ChurnVerdict): string {
  if (verdict.kind === "revert") {
    const others = verdict.revertedPaths.filter((path) => path !== verdict.path);
    const suffix = others.length > 0 ? ` (also reverted this run: ${others.join(", ")})` : "";
    return `\`${verdict.path}\` was edited back to a state it already had${suffix}.`;
  }
  return "";
}
