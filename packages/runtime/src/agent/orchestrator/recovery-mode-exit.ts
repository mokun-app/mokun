/**
 * Move-exit resolution for RecoveryMode.
 *
 * A mode with no reachable resolution is worse than no mode: while it stands,
 * `resolveRecoveryArmPrecedence` answers `active_contract_stands` for every
 * other recovery of the submit. Each mode therefore resolves on its OWN exit
 * evidence, through exactly one of these owners:
 *
 * - a successful workspace write — `shouldClearRecoveryOnSuccessfulWrite`;
 * - a well-formed turn — transient kinds (`isTransientRecoveryMode`);
 * - evidence liveness — `evidence_gated` kinds resolve in `LoopTurnContext`
 *   once their arming evidence is gone (`isRecoveryModeResolvedByEvidence`);
 * - the move itself — THIS module: modes whose required next action is a tool
 *   call that is neither a write nor an answer resolve when an executed batch
 *   made that move — `execute_required_tool`, `wait_on_background_task`
 *   (including a `subagent_task` wait from the sub-agent batch, which runs
 *   outside the regular post-effects), `switch_tool_or_strategy` for `tool_cycle` (a
 *   successful call outside the cycle) and for a bug hunt's `explore_exhausted` (a
 *   successful call that is not another read), and `change_strategy_after_failures`
 *   (a successful call ends the failure streak the mode was armed on);
 * - a dedicated evidence handler (verification pass, browser verify, high-rung
 *   locate) or the answer / completion that ends the submit.
 *
 * `recovery-mode-exit.inventory.test.ts` pins every kind to one of these.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { RECOVERY_MODE_CLASSIFICATION } from "../harness-strictness.js";
import { isExploreOnlyCall } from "./explore-budget-policy.js";
import { toolCallSignature } from "../stream-accumulator.js";
import { isBackgroundLifecycleCall } from "./tool-call-post-effects-background-wait.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { isToolError } from "./tool-executor.js";
import { callNeverRan } from "./turn-budget-rollback.js";

export interface ExecutedMove {
  call: ProviderToolCall;
  content: string;
  harnessRefusal?: true;
}

/** True when an executed batch made the tool move the mode requires. */
export function isRecoveryMoveMade(
  mode: RecoveryModeState,
  executed: readonly ExecutedMove[]
): boolean {
  // The move is the call the model made, success or failure — only a call the
  // harness (or the user) refused never reached its tool.
  const ran = executed.filter((entry) => !callNeverRan(entry));
  switch (mode.requiredNextAction) {
    case "execute_required_tool": {
      // An evidence-gated mode (greenfield scaffold) exits on its evidence, not
      // on touching one of its suggested tools — a spec read is not a scaffold.
      if (RECOVERY_MODE_CLASSIFICATION[mode.kind].strictnessClass === "evidence_gated") {
        return false;
      }
      const suggested = new Set(mode.suggestedTools ?? []);
      return ran.some((entry) => suggested.size === 0 || suggested.has(entry.call.function.name));
    }
    case "wait_on_background_task":
      return ran.some((entry) => isBackgroundLifecycleCall(entry.call));
    case "switch_tool_or_strategy": {
      // A bug hunt's re-read stall ends with any call that is not another
      // read: the check that tests a hypothesis, or the edit it implies.
      if (mode.kind === "explore_exhausted") {
        return succeeded(ran).some((entry) => !isExploreOnlyCall(entry.call));
      }
      // Only a cycle carries its own exit evidence; other kinds on this action
      // resolve on their write.
      if (mode.kind !== "tool_cycle") return false;
      const cycle = new Set(mode.cycleSignatures ?? []);
      return succeeded(ran).some(
        (entry) => !cycle.has(entry.call.function.name) && !cycle.has(toolCallSignature(entry.call))
      );
    }
    case "change_strategy_after_failures":
      return succeeded(ran).length > 0;
    default:
      return false;
  }
}

function succeeded(ran: readonly ExecutedMove[]): readonly ExecutedMove[] {
  return ran.filter((entry) => !isToolError(entry.content, entry.call.function.name));
}

/**
 * Resolve the standing mode if `executed` made its move. Shared by the regular
 * post-effects and the `spawn_subagent` phase, which never reaches them.
 */
export function resolveRecoveryMoveExit(
  loopCtx: Pick<PostEffectContext["loopCtx"], "activeRecoveryMode" | "clearRecoveryMode">,
  executed: readonly ExecutedMove[]
): void {
  const mode = loopCtx.activeRecoveryMode;
  if (mode && isRecoveryMoveMade(mode, executed)) loopCtx.clearRecoveryMode();
}

/**
 * Post-effect: resolve the mode that stood when this batch started if the batch
 * made its move. Runs before any post-effect can arm a new mode, so a contract
 * minted by this batch is never cleared by the same batch.
 */
export function applyRecoveryMoveExit(ctx: PostEffectContext): void {
  resolveRecoveryMoveExit(
    ctx.loopCtx,
    ctx.regularCalls.map((call, index) => ({
      call,
      content: ctx.results[index]?.content ?? "",
      ...(ctx.results[index]?.harnessRefusal ? { harnessRefusal: true as const } : {})
    }))
  );
}
