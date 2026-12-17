import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import { armsModelTextHeuristics } from "../harness-strictness.js";
import { createHash } from "node:crypto";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  buildExploreThinkingDemoteAdvisory,
  dueExplorationVoices,
  isExploreOnlyBatch,
  isBudgetNeutralBatch,
  settleExplorationLatches,
  exploreBudgetLimit,
  EXPLORE_THINKING_DEMOTE_AFTER,
  type ExplorationVoice
} from "./explore-budget-policy.js";
import { extractReadSubjectsFromToolCalls } from "./turn-efficiency-advisor.js";
import { mergeUniqueSubjects, nextStagnantBudgetTurns } from "./intervention-fingerprint-budget.js";
import { readTargetPaths } from "./tool-call-parsing.js";
import {
  isEffectiveHighRungDiscoveryCall,
  isHighRungDiscoveryToolName
} from "./discovery-craft-policy.js";
import {
  captureBudgets,
  callNeverRan,
  rollbackDeniedBudgets,
  type RefusalReadableResult
} from "./turn-budget-rollback.js";
import type { LoopTurnContext } from "./loop-turn-context.js";
import { recordRecoveryWithCeiling } from "./recovery-facade.js";
import {
  buildExploreRecoveryMode,
  familyOfNextAction,
  type RecoveryModeState
} from "./recovery-mode.js";
import type { GuardExecutionState, PreGuardStep } from "./tool-call-pre-guards-types.js";
import { isBuildPhaseScaffoldReadBatch } from "./build-phase-scaffold-policy.js";

/**
 * A read/locate explicitly named as the active recovery's next tool is progress
 * toward that contract, not another explore-only turn. Match both the action
 * lane and its concrete suggested tools; path-scoped remedies must stay on the
 * named subjects so unrelated browsing still spends its normal budget.
 */
export function isPrescribedRecoveryRemedyExploreBatch(
  mode: RecoveryModeState | null | undefined,
  regularCalls: ProviderToolCall[],
  spawnCallCount: number
): boolean {
  if (!mode || !isExploreOnlyBatch(regularCalls, spawnCallCount)) return false;
  const lane = familyOfNextAction(mode.requiredNextAction);
  if (lane !== "locate" && lane !== "repair") return false;
  const suggestedTools = new Set(mode.suggestedTools ?? []);
  if (suggestedTools.size === 0) return false;
  const subjects = new Set((mode.subjectPaths ?? []).map(normalizeWorkspaceRelPath));
  return regularCalls.every((call) => {
    if (!suggestedTools.has(call.function.name)) return false;
    // A locate the discovery gate would not accept is no remedy either.
    if (
      isHighRungDiscoveryToolName(call.function.name) &&
      !isEffectiveHighRungDiscoveryCall(call)
    ) {
      return false;
    }
    if (subjects.size === 0) return true;
    const paths = readTargetPaths(call.function.name, call.function.arguments);
    return paths.length > 0 && paths.every((path) => subjects.has(normalizeWorkspaceRelPath(path)));
  });
}

type LoopCtx = GuardExecutionState["options"]["loopCtx"];

/**
 * The one explore limit for this run — every read of the budget (charge-time
 * freeze, steer threshold) goes through here, so an act class
 * that widens the window (bug reports) cannot freeze the counter at one limit
 * while steering starts at another.
 */
export function resolveRunExploreBudgetLimit(loopCtx: LoopCtx): number {
  return exploreBudgetLimit(
    loopCtx.runGoal,
    loopCtx.taskHarness.servingClass,
    loopCtx.taskHarness.actClass
  );
}

export function isRunExploreBudgetExhausted(loopCtx: LoopCtx): boolean {
  return loopCtx.explore.turns >= resolveRunExploreBudgetLimit(loopCtx);
}

/**
 * Finite budget for the exhausted-explore voice. Exhaustion would otherwise
 * steer every explore-only turn for as long as the stall lasts (the counter is
 * frozen at the limit), with no bound but the turn cap. Each steered exhausted
 * turn spends one attempt per stagnant subject set, under a per-submit ceiling
 * nothing refunds. When spent, the heuristic accepts the turn: no steer, no
 * arming, the calls run (AGENTS.md "default is act"). What bounds the loop from
 * there is the loop plane every turn is subject to — identical-call repetition
 * and reasoning/tool-cycle aborts (`loop_global`) — and the submit turn cap.
 */
export const EXPLORE_EXHAUSTED_STEER_LIMIT = 2;
export const EXPLORE_EXHAUSTED_STEER_CEILING = 6; // @provenance cap
export const EXPLORE_EXHAUSTED_STEER_BUDGET_KEY = "explore_exhausted_steer";

function spendExploreExhaustedSteer(state: GuardExecutionState, role: string): boolean {
  const record = state.options.recordRecovery;
  if (!record) return true;
  const { loopCtx } = state.options;
  const subjectKey = createHash("sha1")
    .update(loopCtx.explore.fingerprint?.key ?? "none")
    .digest("hex")
    .slice(0, 12);
  const event = recordRecoveryWithCeiling(
    record,
    {
      kind: "loop_recovery",
      subject: role,
      causeCode: "explore_budget_exhausted",
      budgetKey: `${EXPLORE_EXHAUSTED_STEER_BUDGET_KEY}:${subjectKey}`,
      cause: "consecutive explore-only turns on the same subjects past the explore budget",
      remedy: "act on what was already read (edit or answer)",
      scope: "submit"
    },
    EXPLORE_EXHAUSTED_STEER_LIMIT,
    {
      budgetKey: `${EXPLORE_EXHAUSTED_STEER_BUDGET_KEY}:total`,
      limit: EXPLORE_EXHAUSTED_STEER_CEILING
    }
  );
  return event.allowed;
}

/**
 * Move the explore / floor-discovery counters for one batch. Pure accounting —
 * no steering — so the pre-guard spine can replay it for the calls that
 * actually survive. Returns false when the batch is budget-neutral (the harness'
 * own archive read-back, scaffold inventory, an active recovery's remedy).
 *
 * `entryMode` is the recovery contract active BEFORE this batch: a mode armed
 * later in the same batch (or by this step's own commit) must not change how
 * the batch is charged when the spine re-charges the survivors.
 */
function chargeExploreBudgets(
  loopCtx: LoopCtx,
  calls: ProviderToolCall[],
  spawnCallCount: number,
  entryMode: RecoveryModeState | null
): boolean {
  // Every pre-guard charge re-baselines the execution-settle flag: it belongs
  // to the batch this call measures, not to a stale one.
  loopCtx.explore.clearStash();
  // Reading back an oversized result the harness archived itself is neither
  // browsing nor acting — it is undoing a harness truncation. Leave every
  // counter exactly where it was and let the batch run.
  if (isBudgetNeutralBatch(calls, spawnCallCount)) return false;
  // Post-bootstrap scaffold inventory is the work — do not charge explore
  // (and do not reset it either; that would let scaffold paging buy budget).
  if (isBuildPhaseScaffoldReadBatch(calls, spawnCallCount, loopCtx.scaffold.establishedPaths)) {
    return false;
  }
  // An active verification/recovery contract owns its prescribed remedy. Do not
  // charge that read/locate toward explore exhaustion or replace its voice.
  if (
    entryMode?.kind === "verification_blocked" ||
    isPrescribedRecoveryRemedyExploreBatch(entryMode, calls, spawnCallCount)
  ) {
    return false;
  }
  const isExploreOnly = isExploreOnlyBatch(calls, spawnCallCount);
  // Once a budget is exhausted, freeze the counter while the model keeps
  // exploring — climbing 6→10 on steered retries was punishment for standing
  // still. Reset only when the streak breaks (a non-explore / mutate batch).
  if (!isRunExploreBudgetExhausted(loopCtx) && isExploreOnly) {
    chargeExploreOnlyTurn(loopCtx, calls, spawnCallCount);
  } else if (!isExploreOnly) {
    // The batch resets the streak by name; if execution then refuses the
    // non-explore call, only research ran — the settle restores it.
    loopCtx.explore.stashStreakAndReset();
  }
  return true;
}

/** One stagnant-eligible explore-only turn: subjects, fingerprint, counter. */
function chargeExploreOnlyTurn(
  loopCtx: LoopCtx,
  calls: ProviderToolCall[],
  spawnCallCount: number
): void {
  const batchSubjects = extractReadSubjectsFromToolCalls(
    calls.map((tc) => ({ name: tc.function.name, arguments: tc.function.arguments }))
  );
  const accumulated = mergeUniqueSubjects(loopCtx.explore.subjects, batchSubjects);
  const next = nextStagnantBudgetTurns({
    currentTurns: loopCtx.explore.turns,
    isEligibleTurn: true,
    spawnCallCount,
    previousFingerprint: loopCtx.explore.fingerprint,
    subjects: batchSubjects.length === 0 ? batchSubjects : accumulated,
    fingerprintPrefix: "explore",
    emptySubjects: "fail_open"
  });
  loopCtx.explore.setTurns(next.turns);
  if (batchSubjects.length > 0) {
    loopCtx.explore.setOutcome(next.fingerprint, accumulated);
  }
}

/**
 * Restore the explore streak and charge the turn when execution refusals
 * leave only research behind. The pre-guard saw the non-explore name (a
 * shell_exec beside the reads) and reset the streak; the refused call never
 * ran, so the executed turn WAS research-only — otherwise a blocked shell call
 * would buy the next search. Only a batch whose charge actually took the reset
 * branch (the saved streak) settles, and the exhausted-freeze applies too.
 * Spawn counts are unknown here; passing 0 keeps sub-agent batches conservatively
 * uncharged rather than misclassified.
 */
export function settleExploreBudgetAfterRefusals(
  loopCtx: LoopTurnContext,
  regularCalls: readonly ProviderToolCall[],
  results: Array<RefusalReadableResult | undefined>
): void {
  const before = loopCtx.explore.streakBeforeReset;
  loopCtx.explore.clearStash();
  if (!before) return;
  const refused = regularCalls.map((_, index) => {
    return callNeverRan(results[index]);
  });
  if (!refused.some(Boolean)) return;
  const survivors = regularCalls.filter((_, index) => !refused[index]);
  if (survivors.length === 0 || !isExploreOnlyBatch(survivors, 0)) return;
  loopCtx.explore.restoreStreak(before);
  if (isRunExploreBudgetExhausted(loopCtx)) return;
  chargeExploreOnlyTurn(loopCtx, survivors, 0);
}

function sameCallIds(a: readonly ProviderToolCall[], b: readonly ProviderToolCall[]): boolean {
  return a.length === b.length && a.every((tc, index) => tc.id === b[index]!.id);
}

function emitRecoveryModeControl(
  state: GuardExecutionState,
  mode: RecoveryModeState,
  options?: { oneShot: true; ttlTurns: number }
): void {
  const { sink } = state.options;
  sink.addStructuredControl("recovery-mode", { kind: "recovery-mode", mode }, options);
}

/**
 * Explore-only budget for every role. Open-ended audit/review tasks in code
 * mode would otherwise browse forever.
 *
 * Every voice here is a fail-open heuristic interception (guard-registry
 * `explore_budget`): it steers and arms
 * RecoveryMode only after the policy verdict acts, and never strips a call.
 * Counters are charged for the batch this step sees and settled by the spine
 * against the calls that survive the later steps; the steering itself is a
 * spine `commit`, decided against those survivors — a rejected batch arms,
 * advises and steers nothing. Which voice speaks is decided by the one
 * exploration ladder (`dueExplorationVoices`) — at most one per batch.
 */
export const exploreBudgetStep: PreGuardStep = (state) => {
  const { spawnCallCount, loopCtx } = state.options;
  const entryBudgets = captureBudgets(loopCtx);
  // Post-effects needs it too: a refusal decided at EXECUTION moves these
  // counters before anyone knows the call never ran (see turn-budget-rollback).
  loopCtx.explore.noteTurnEntry(entryBudgets);
  const entryMode = loopCtx.activeRecoveryMode;
  const charged = [...state.regularCalls];
  let counted = chargeExploreBudgets(loopCtx, charged, spawnCallCount, entryMode);
  state.onSettle((survivors) => {
    if (sameCallIds(survivors, charged)) return;
    rollbackDeniedBudgets(loopCtx, entryBudgets);
    // A rejected batch (no survivors, no spawns) never ran: entry state stands.
    counted =
      (survivors.length > 0 || spawnCallCount > 0) &&
      chargeExploreBudgets(loopCtx, [...survivors], spawnCallCount, entryMode);
  });
  state.commit((survivors) => {
    if (!counted || survivors.length === 0) return;
    steerExploration(state);
  });
};

function steerExploration(state: GuardExecutionState): void {
  const { loopCtx } = state.options;
  settleExplorationLatches(loopCtx.explore.steerLatches, { exploreTurns: loopCtx.explore.turns });
  const due = dueExplorationVoices({
    verdictActs: state.previewAction("explore_budget") !== "allow",
    modelTextHeuristics: armsModelTextHeuristics(loopCtx.taskHarness.servingClass),
    exhausted: isRunExploreBudgetExhausted(loopCtx),
    exploreTurns: loopCtx.explore.turns,
    latched: loopCtx.explore.steerLatches
  });
  for (const voice of due) {
    if (speakExplorationVoice(voice, state)) return;
  }
}

/** Speak one voice. False when it declined (verdict allowed every call, budget spent). */
function speakExplorationVoice(voice: ExplorationVoice, state: GuardExecutionState): boolean {
  const { loopCtx } = state.options;
  switch (voice) {
    case "explore_exhausted":
      return speakExploreExhausted(state);
    case "thinking_demote":
      loopCtx.explore.steerLatches.add("thinking_demote");
      speakThinkingDemote(state);
      return true;
  }
}

function speakThinkingDemote(state: GuardExecutionState): void {
  const { loopCtx, sink } = state.options;
  const advisory = buildExploreThinkingDemoteAdvisory(loopCtx.explore.turns, loopCtx.runGoal);
  sink.addStructuredControl("explore-thinking-demote", advisory, {
    oneShot: true,
    ttlTurns: 2,
    isResolved: (ctx) => (ctx.exploreOnlyTurns ?? 0) < EXPLORE_THINKING_DEMOTE_AFTER
  });
}

/**
 * One channel: the armed mode and its run-control (written append-only into
 * history). The policy verdict already acted (`dueExplorationVoices`), so the
 * calls carry no steer note of their own.
 */
function speakExploreExhausted(state: GuardExecutionState): boolean {
  const { role, loopCtx } = state.options;
  // Finite voice: once the budget for this stall is spent the turn is accepted.
  if (!spendExploreExhaustedSteer(state, role)) return false;
  const exploreMode = buildExploreRecoveryMode(
    loopCtx.explore.turns,
    loopCtx.runGoal,
    loopCtx.taskHarness.actClass
  );
  loopCtx.armRecoveryMode(exploreMode);
  emitRecoveryModeControl(state, exploreMode);
  return true;
}
