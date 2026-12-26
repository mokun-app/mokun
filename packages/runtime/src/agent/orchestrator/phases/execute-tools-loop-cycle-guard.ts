/**
 * execute-tools sub-phase: loop-cycle policy checks that only apply when the
 * turn requested tool calls — the web-collection browser-detour redirect and
 * the reasoning/tool-pattern turn-cycle abort/warn handling. See
 * `runExecuteToolsPhase` for the overall phase spine.
 */

import {
  historyIncludesWebCollectionExecution,
  historyRecommendedDynamicBrowser,
  isWebFetchCollectionCall,
  shouldOfferWebCollectionLoopRecovery,
  webCollectionInstruction
} from "../web-collection-policy.js";
import { noteWebCollectionFallbackOnce } from "../web-collection-redirect.js";
import { isBrowserQaToolName } from "../../qa-gate.js";
import type { SubmitCountersHost } from "../host-submit-counters-state.js";
import { retryAfterRecovery, type RetryTurn } from "./complete-turn.js";
import type { RecoveryEvent } from "../../turn/run/recovery-engine.js";
import { escalateStuckLoop, type LoopEscalationHost } from "./execute-tools-loop-escalation.js";
import { HARNESS_STOP_REASONING_CYCLE_EXHAUSTED } from "../../../display-catalog/harness-stop.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";
import type { RunControlState } from "./run-control-types.js";
import { setStructuredRunControl } from "../run-controls.js";
import {
  buildToolCycleRecoveryMode,
  buildNoMutateToolCycleRecoveryMode
} from "../../policy/recovery/recovery-mode.js";
import { isNoMutateStuckPattern } from "../loop-recovery.js";
import { hasControlMomentum } from "../control-arbitration.js";
import type { ExecutePhaseHost } from "./phase-hosts.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

/**
 * First-strike loop warning (WARN executes; only ABORT discards). A structured
 * advisory, not free-form `[SYSTEM WARNING: …]` prose — the RecoveryMode contract
 * arrives only when the cycle escalates to ABORT.
 */
export function buildLoopWarningAdvisory(
  browserOnly: boolean
): Extract<RunControlState, { kind: "advisory" }> {
  return browserOnly
    ? {
        kind: "advisory",
        family: "optimization_nudge",
        summary:
          "You are repeating the same browser observation pattern. " +
          "One console check and one screenshot are enough unless code changed.",
        requiredNextAction:
          "take ONE decisive interaction, or switch to workspace tools / static verification",
        forbiddenPatterns: ["another observation-only browser round without a code change"],
        exitCondition: "an interaction, a workspace edit, or a different verification route"
      }
    : {
        kind: "advisory",
        family: "optimization_nudge",
        summary: "You are repeating the same reasoning and tool pattern.",
        requiredNextAction:
          "state what the last tool result changed, then choose a different approach or give the final answer",
        forbiddenPatterns: ["repeating the same plan and tool calls"],
        exitCondition: "a different tool/strategy or the final answer"
      };
}

type DiscardAssistantTurn = (code?: string) => void;

/** Browser observation loop while web collection is possible: steer the model to `web_fetch` collect mode. */
function switchLoopToWebCollection(
  host: Pick<OrchestratorHost, "loopGuard" | "setRunControl"> &
    SubmitCountersHost<"webCollectionBrowserFallbackNotified" | "noteWebCollectionFallback">,
  webCollectionAlreadyRan: boolean,
  webSwitch: RecoveryEvent,
  discardCurrentAssistantTurn: DiscardAssistantTurn
): RetryTurn {
  discardCurrentAssistantTurn();
  if (!webCollectionAlreadyRan) {
    host.setRunControl("web-collection-detour", webCollectionInstruction("observation_loop"), {
      ttlTurns: 3
    });
  } else {
    noteWebCollectionFallbackOnce(host);
  }
  host.loopGuard.reset();
  return retryAfterRecovery(webSwitch);
}

type DiagnoseToolCycleHost = LoopEscalationHost;

/** The same reasoning/tool pattern across turns: the shared loop escalation with the cycle's evidence and mode. */
function diagnoseToolCycle(
  host: DiagnoseToolCycleHost,
  tctx: TurnContext,
  toolCalls: ProviderToolCall[],
  canSwitchToWebCollection: boolean,
  discardCurrentAssistantTurn: DiscardAssistantTurn
): Promise<TurnOutcome> {
  const stuckPattern = toolCalls.map((tc) => tc.function.name).join(", ");
  const priorRecoveries = host.submitCounters.loopRecoveryCount;
  const previousResult = host.loopGuard.previousResultSummary(toolCalls);
  const toolNames = toolCalls.map((tc) => tc.function.name);
  return escalateStuckLoop(host, tctx, {
    stuckOn: stuckPattern,
    causeCode: "reasoning_tool_cycle",
    cause: "the same reasoning and tool pattern repeated across turns",
    stepArguments: JSON.stringify({ pattern: stuckPattern, kind: "reasoning_tool_cycle" }),
    description: [
      "The agent repeated the same reasoning and tool pattern across multiple turns, even though tool arguments may have changed.",
      previousResult ? `Last tool result already in context: ${previousResult}` : ""
    ]
      .filter(Boolean)
      .join(" "),
    exhausted: (limit) => ({
      text: HARNESS_STOP_REASONING_CYCLE_EXHAUSTED(limit),
      reason: "reasoning_cycle_exhausted"
    }),
    afterDiagnosis: () => discardCurrentAssistantTurn(),
    buildMode: (diagnosis) => {
      const summary = previousResult
        ? `${diagnosis}\n\nEvidence already fetched: ${previousResult}`
        : diagnosis;
      return isNoMutateStuckPattern(stuckPattern) && priorRecoveries >= 1
        ? buildNoMutateToolCycleRecoveryMode(summary, toolNames)
        : buildToolCycleRecoveryMode(summary, toolNames, !canSwitchToWebCollection);
    }
  });
}

/** Spend the once-per-submit web-collection switch; `null` when already used. */
function spendWebCollectionSwitch(
  host: Pick<OrchestratorHost, "recordRecovery">
): RecoveryEvent | null {
  const event = spendRecovery(host, RECOVERY_BUDGETS.webCollectionSwitch, {
    kind: "loop_recovery",
    subject: "web collection switch",
    causeCode: "web_collection_switch",
    cause: "browser/screenshot observation loop while web collection was possible",
    remedy: 'switch to web_fetch with {"mode":"collect"}'
  });
  return event.allowed ? event : null;
}

type AbortToolCycleHost = DiagnoseToolCycleHost &
  Parameters<typeof spendWebCollectionSwitch>[0] &
  Parameters<typeof switchLoopToWebCollection>[0] &
  Pick<OrchestratorHost, "history" | "loopGuard" | "registry">;

/** A cycle past the abort threshold: the once-per-submit web-collection switch, else the diagnosed recovery. */
async function abortToolCycle(
  host: AbortToolCycleHost,
  tctx: TurnContext,
  toolCalls: ProviderToolCall[],
  webCollectionAlreadyRan: boolean,
  discardCurrentAssistantTurn: DiscardAssistantTurn
): Promise<TurnOutcome> {
  const canSwitchToWebCollection = shouldOfferWebCollectionLoopRecovery({
    hasWebFetchTool: host.registry.has("web_fetch"),
    webIntent: tctx.loopCtx.taskHarness.webIntent,
    usesBrowserQaTool: toolCalls.some((tc) => isBrowserQaToolName(tc.function.name))
  });
  const webSwitch =
    canSwitchToWebCollection && host.submitCounters.loopRecoveryCount >= host.maxLoopRecoveries
      ? spendWebCollectionSwitch(host)
      : null;
  if (webSwitch) {
    return switchLoopToWebCollection(
      host,
      webCollectionAlreadyRan,
      webSwitch,
      discardCurrentAssistantTurn
    );
  }
  return diagnoseToolCycle(
    host,
    tctx,
    toolCalls,
    canSwitchToWebCollection,
    discardCurrentAssistantTurn
  );
}

export type ToolCallLoopCycleHost = AbortToolCycleHost &
  Pick<OrchestratorHost, "history" | "loopGuard"> &
  Pick<ExecutePhaseHost, "maybeRedirectWebCollectionDetour">;

/**
 * Web-collection detour redirect and the reasoning/tool turn-cycle
 * abort/warn checks. Only relevant when `toolCalls.length > 0`. Returns a
 * `TurnOutcome` when the caller must return immediately, or `null` to
 * continue the phase.
 */
export async function checkToolCallLoopCycle(
  host: ToolCallLoopCycleHost,
  tctx: TurnContext,
  content: string,
  reasoningContent: string | undefined,
  toolCalls: ProviderToolCall[],
  discardCurrentAssistantTurn: DiscardAssistantTurn
): Promise<TurnOutcome | null> {
  const usesStaticWebFetch = toolCalls.some(
    (tc) => tc.function.name === "web_fetch" && !isWebFetchCollectionCall(tc)
  );
  const history = host.history.getHistory();
  const webCollectionAlreadyRan = historyIncludesWebCollectionExecution(history);
  const dynamicBrowserRecommended = historyRecommendedDynamicBrowser(history);
  const detourRecovery = host.maybeRedirectWebCollectionDetour({
    webIntent: tctx.loopCtx.taskHarness.webIntent,
    toolCalls,
    webCollectionAlreadyRan,
    dynamicBrowserRecommended,
    usesStaticWebFetch,
    discardTurn: () => discardCurrentAssistantTurn("web_collection_redirect")
  });
  if (detourRecovery) return retryAfterRecovery(detourRecovery);

  const cycle = host.loopGuard.checkTurnCycle({
    content,
    reasoningContent,
    toolCalls
  });
  // A model that is visibly converging is not looping. `hasControlMomentum` is
  // the shared definition of "already moving" (two productive turns in a row, or
  // a recovery the model is following) and the nudge arbitration already trusts
  // it. Without this check the cycle guard would punish momentum instead.
  const momentum = hasControlMomentum(tctx.loopCtx);
  if (cycle.shouldAbort && !momentum) {
    return abortToolCycle(
      host,
      tctx,
      toolCalls,
      webCollectionAlreadyRan,
      discardCurrentAssistantTurn
    );
  }
  if (cycle.shouldWarn && !momentum) {
    const browserOnly = toolCalls.every((tc) => isBrowserQaToolName(tc.function.name));
    setStructuredRunControl(host, "loop-warning", buildLoopWarningAdvisory(browserOnly), {
      oneShot: true
    });
    // WARN executes; only ABORT discards. Discarding here threw away runnable
    // edits from the second similar turn onward — the guard that exists to stop
    // non-convergence most reliably stopped convergent work. The
    // warning still reaches the model as a run control on the next turn.
    return null;
  }

  return null;
}
