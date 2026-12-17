/**
 * Explore-only turn budget (Harness plane).
 *
 * Consecutive *stagnant* explore turns (the same files and line windows
 * re-read, with no new subjects) are a class failure: open-ended audit/review
 * tasks keep paging the same slice forever.
 *
 * One counter for every role. Acting (non-explore tool or spawn) resets it.
 * Reading a new file or a new line window is progress and resets the streak —
 * pagination of a large file is exploration, not a reread loop.
 *
 * A sibling **no-mutate** counter covers the hole where `shell_exec` (tsc/find)
 * resets explore budget while producing no writes — read+verify spirals that
 * never author files.
 *
 * This module is the ONE exploration owner: the five
 * exploration voices — exhausted budget, armed high-rung locate, floor
 * discovery, outside-only shell theater, thinking demote — are chosen by
 * {@link dueExplorationVoices} in one precedence order, and at most one speaks
 * per batch. Classifiers stay with their domain owners (floor/high-rung tiers
 * in `discovery-*-policy.ts`, shell file touches in `shell-path-resolution.ts`).
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { resolveEffectiveShellToolName } from "../../tools/shell-task-actions.js";
import { looksLikeShellFileReadCommand } from "../../tools/shell-file-read-policy.js";
import { shellCommandFromToolCall } from "./discovery-craft-policy.js";
import { readTargetPaths } from "./tool-call-parsing.js";
import { isWorkspaceDiscoveryCall } from "./tool-progress-classes.js";
import type { RunGoal } from "./run-goal-policy.js";
import type { ServingClass, UserActClass } from "../task-harness-types.js";
import type { EvidenceRequirementTier } from "../harness-check-plan.js";
import { resolveHarnessBudgetLimit } from "../harness-strictness.js";
import { TOOL_RESULT_ARCHIVE_DIR } from "./tool-result-budget.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

/**
 * Re-reading a tool result the harness itself truncated is recovery, not
 * browsing.
 *
 * `tool-result-budget.ts` archives oversized results under
 * `.mokun/tool-output/` and tells the model the way back — "`workspace_read`
 * with that path plus offset/limit, or `workspace_search` scoped to
 * `.mokun/tool-output`". Both of those are explore-only tools, so following the
 * harness's own instruction must not raise `exploreOnlyTurns` toward the explore
 * steer — the harness would charge for undoing its own truncation.
 */
const ARCHIVE_DIR_POSIX = TOOL_RESULT_ARCHIVE_DIR.replace(/\\/g, "/");

export function isToolOutputArchivePath(candidate: string | undefined): boolean {
  if (!candidate) return false;
  const normalized = normalizeWorkspaceRelPath(candidate);
  return normalized === ARCHIVE_DIR_POSIX || normalized.startsWith(`${ARCHIVE_DIR_POSIX}/`);
}

/** True when the call only revisits harness-archived tool output. */
export function isToolOutputArchiveCall(toolCall: ProviderToolCall): boolean {
  const name = toolCall.function.name;
  if (name === "workspace_read" || name === "workspace_glob" || name === "workspace_ls") {
    const paths = readTargetPaths(name, toolCall.function.arguments);
    return paths.length > 0 && paths.every(isToolOutputArchivePath);
  }
  if (name === "workspace_search") {
    const args = parseNormalizedToolArguments(toolCall.function.arguments, { toolName: name });
    const scope = typeof args.path === "string" ? args.path : args.scope;
    return isToolOutputArchivePath(typeof scope === "string" ? scope : undefined);
  }
  return false;
}

/** Consecutive explore-only turns allowed before the next explore batch is blocked (fragile baseline). */
export const MAX_EXPLORE_ONLY_TURNS = resolveHarnessBudgetLimit({
  kind: "explore_only",
  servingClass: "local_fragile",
  goal: "change"
});

/**
 * Investigation requests terminate in an answer, not a write — they need a
 * longer browse window before the budget demands synthesis; at the change-run
 * limit a bug-audit would still be mapping the tree and then be told to edit a
 * file the user never asked to change.
 */
export const MAX_EXPLORE_ONLY_TURNS_INVESTIGATE = resolveHarnessBudgetLimit({
  kind: "explore_only",
  servingClass: "local_fragile",
  goal: "investigate"
});

export function exploreBudgetLimit(
  goal: RunGoal = "change",
  servingClass: ServingClass = "local_fragile",
  actClass?: UserActClass,
  evidenceTier?: EvidenceRequirementTier
): number {
  return resolveHarnessBudgetLimit({
    kind: "explore_only",
    servingClass,
    goal,
    ...(actClass ? { actClass } : {}),
    ...(evidenceTier ? { evidenceTier } : {})
  });
}

/**
 * After this many consecutive identical-window explore turns, steer EXPLORE → ACT
 * until the agent acts (edit/verify/answer). Fires only on evidenced rereads of
 * the same files and line ranges — new files or new offsets reset the streak.
 */
export const EXPLORE_THINKING_DEMOTE_AFTER = 2;

/**
 * A read is a read regardless of transport. Name-only classification let
 * `shell_exec cat src/foo.ts` reset the explore budget, so the guard taught the
 * model to spell its reads as shell instead of stopping them — the budget was
 * bypassable by anyone who noticed. The shell airlock now redirects
 * in-workspace pager reads, and this keeps the accounting honest for whatever
 * still reaches the loop (out-of-workspace dumps, `git show`, `awk`).
 */
export function isExploreOnlyCall(toolCall: ProviderToolCall): boolean {
  if (isWorkspaceDiscoveryCall(toolCall.function.name, toolCall.function.arguments)) return true;
  const command = shellCommandFromToolCall(toolCall);
  return command !== undefined && looksLikeShellFileReadCommand(command);
}

/**
 * Calls whose turn the HARNESS or the USER caused, not the model's own browsing.
 *
 * - `shell_task` wait/read/kill (legacy `shell_wait` / `shell_read` /
 *   `shell_kill`): collecting (or ending) a background task the model already
 *   started. The work is running; polling or
 *   stopping it is the only legal move, and there is nothing to write until it
 *   returns.
 * - `request_user_input`: handing control to the user. Other planes actively
 *   push the model toward this tool when it narrates a question instead of
 *   asking one — counting it toward a stall budget would make one plane
 *   forbid what its sibling demands.
 */
const BUDGET_NEUTRAL_TOOLS = new Set([
  "shell_wait",
  "shell_read",
  "shell_kill",
  "request_user_input",
  "request_run_goal"
]);

/**
 * Batch that is neither progress nor stalling, so both counters stay untouched.
 *
 * Neutral rather than resetting, for the reason the archive case already
 * records: a resetting classification would let a model buy budget — start a
 * sleep, poll it, and the stall streak clears forever.
 *
 * This is what a long-running skill needs: setup questions plus a wait on the
 * skill's own installer would otherwise push the no-mutate streak up, and the
 * guard would demand a workspace write or a "final Done summary" for research
 * that has not run yet. The model could only comply by narrating "I'll check
 * back shortly" and stopping, which is precisely the behaviour the budget
 * exists to prevent.
 */
export function isBudgetNeutralBatch(
  regularCalls: readonly ProviderToolCall[],
  spawnCallCount: number
): boolean {
  if (spawnCallCount > 0) return false;
  if (regularCalls.length === 0) return false;
  return regularCalls.every(
    (tc) =>
      isToolOutputArchiveCall(tc) ||
      BUDGET_NEUTRAL_TOOLS.has(
        resolveEffectiveShellToolName(tc.function.name, tc.function.arguments)
      )
  );
}

export function isExploreOnlyBatch(
  regularCalls: ProviderToolCall[],
  spawnCallCount: number
): boolean {
  if (spawnCallCount > 0) return false;
  if (regularCalls.length === 0) return false;
  return regularCalls.every((tc) => isExploreOnlyCall(tc));
}

export function nextExploreOnlyTurns(
  currentTurns: number,
  isExploreOnly: boolean,
  spawnCallCount: number
): number {
  if (isExploreOnly && spawnCallCount === 0) return currentTurns + 1;
  return 0;
}

/** True when the same files/line windows have been re-read long enough to steer. */
export function shouldDemoteThinkingForExplore(exploreOnlyTurns: number): boolean {
  return exploreOnlyTurns >= EXPLORE_THINKING_DEMOTE_AFTER;
}

/** Structured advisory that demotes extended thinking after an explore streak. */
export function buildExploreThinkingDemoteAdvisory(
  exploreOnlyTurns: number,
  goal: RunGoal = "change"
): Extract<import("./phases/types.js").RunControlState, { kind: "advisory" }> {
  return {
    kind: "advisory",
    family: "optimization_nudge",
    summary: `[EXPLORE → ACT] You re-read the same files for ${exploreOnlyTurns} consecutive turns.`,
    requiredNextAction:
      goal === "investigate" ? "answer from what you already observed" : "edit a known path",
    forbiddenPatterns: ["another read of a file window you already read"],
    exitCondition: goal === "investigate" ? "the findings answer" : "a workspace write"
  };
}

/**
 * The live wire renders blocked traces from `activeRecoveryMode`
 * (`renderBlockedTraceFromMode`); this file keeps no second exploration-limit
 * paragraph.
 */

// ── The exploration ladder ──────────────────────────────────────────────────

/**
 * Every exploration voice, highest precedence first. The first voice that is
 * due AND actually speaks (its guard verdict acts, its finite budget is not
 * spent) is the only one this batch hears: one stall, one voice.
 *
 * - `explore_exhausted` — explore budget spent: steer the calls (block trace).
 * - `thinking_demote` — same-subject reread streak at/over the demote threshold;
 *   once per streak, deferred (not lost) while a stronger voice speaks.
 */
export const EXPLORATION_VOICE_ORDER = ["explore_exhausted", "thinking_demote"] as const;

export type ExplorationVoice = (typeof EXPLORATION_VOICE_ORDER)[number];

/** Voices that speak once per streak; the latch clears when the streak breaks. */
export type LatchedExplorationVoice = "thinking_demote";

export interface ExplorationFacts {
  /** The `explore_budget` guard verdict acts (heuristic tier — fragile baseline). */
  verdictActs: boolean;
  /** `armsModelTextHeuristics` for the run's serving class. */
  modelTextHeuristics: boolean;
  exhausted: boolean;
  /** Consecutive explore-only turns after this batch (the reread streak). */
  exploreTurns: number;
  latched: ReadonlySet<LatchedExplorationVoice>;
}

/**
 * The voices due for this batch, in precedence order. Pure: the step walks
 * the list and stops at the first voice that speaks.
 */
export function dueExplorationVoices(facts: ExplorationFacts): ExplorationVoice[] {
  const due: ExplorationVoice[] = [];
  if (facts.verdictActs && facts.exhausted) due.push("explore_exhausted");
  if (
    facts.modelTextHeuristics &&
    shouldDemoteThinkingForExplore(facts.exploreTurns) &&
    !facts.latched.has("thinking_demote")
  ) {
    due.push("thinking_demote");
  }
  return due;
}

/** A latch survives only while its streak lasts. */
export function settleExplorationLatches(
  latched: Set<LatchedExplorationVoice>,
  batch: { exploreTurns: number }
): void {
  if (!shouldDemoteThinkingForExplore(batch.exploreTurns)) latched.delete("thinking_demote");
}
