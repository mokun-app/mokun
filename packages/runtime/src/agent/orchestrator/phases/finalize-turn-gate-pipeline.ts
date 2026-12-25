/**
 * The final-turn gate pipeline of a text-only answer: the decision context,
 * the web-collection detour redirect, and the interpreter that executes the
 * winning gate's side effects (discard + retry, or a budgeted plan recovery).
 * The gates themselves are pure (`orchestrator/final-turn-gates.ts`).
 */

import {
  deliverableFamilyTool,
  deliverableGateFamily,
  type DeliverableFamily
} from "../../task-harness/task-harness-deliverable-view.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { resolveEffectiveStrictness } from "../../policy/harness-strictness.js";
import { collectSubmitDocumentEvidence } from "../../evidence/numeric-claims.js";
import {
  buildFinalTurnGateContext,
  FINAL_TURN_GATES,
  type FinalTurnGateContext
} from "../final-turn-gates.js";
import { listRunningShellTasks } from "../../../tools/definitions/handlers/shell/shell-task-manager.js";
import { toolCallDeclaredReadOnly } from "../../../tools/tool-effects-read-only.js";
import {
  historyExecutedToolSinceLastUser,
  historyHasToolResultSinceLastUser
} from "../tool-call/tool-call-parsing.js";
import { historyIncludesWebResearchExecution } from "../web-research-policy.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import type { RecoveryEvent } from "../recovery/recovery-engine.js";
import type { BackgroundTaskRef } from "../../policy/recovery/recovery-mode-background-wait.js";
import { rollbackAssistantTurnOutput, type FinalizedAnswer } from "./finalize-turn-discard.js";
import type { OrchestratorHost, TurnContext } from "./types.js";

/**
 * One steer per submit, then the answer is delivered: the text-only plan
 * gates read structure, not certainty, and a heuristic interception fails
 * open (AGENTS.md).
 */
const TEXT_ONLY_TOOL_PLAN_RECOVERY_LIMIT = 1;

/** Per-gate submit budget for `discard_retry` final-turn gates (dead stream, XML remnant, …). @provenance cap */
export const FINAL_TURN_GATE_RETRY_LIMIT = 3;

/**
 * `shell_exec` work THIS submit auto-backgrounded and the model has not engaged
 * since (no shell_task wait/read) — the only background work that may hold a
 * final answer. Earlier submits' servers, `shell_start` tasks, sub-agents and
 * the user's terminal never do; without an owner scope nothing is pending.
 */
function pendingSubmitBackgroundWork(
  host: Pick<OrchestratorHost, "subAgentHandler" | "workspaceRoot">,
  tctx: Pick<TurnContext, "shellTaskOwner">
): BackgroundTaskRef[] {
  // Background sub-agents this orchestrator spawned hold the answer until
  // their report is in (delivered as a notice, or collected with a wait).
  const agents: BackgroundTaskRef[] = host.subAgentHandler.pendingBackground().map((agent) => ({
    id: agent.id,
    command: agent.name,
    status: agent.status,
    kind: "subagent"
  }));
  const owner = tctx.shellTaskOwner;
  if (!owner) return agents;
  const shells: BackgroundTaskRef[] = listRunningShellTasks(host.workspaceRoot, {
    origin: "exec",
    orchestrator: owner.orchestrator,
    submit: owner.submit,
    unobservedBackgroundOnly: true
  }).map((task) => ({
    id: task.id,
    ...(task.command ? { command: task.command } : {}),
    status: task.status,
    kind: "shell" as const
  }));
  return [...shells, ...agents];
}

/**
 * The snapshot's deliverable family and whether this request already acted on
 * it. The family is a routing hint, so any call that is not declared read-only
 * counts as acting, not only the family's renderer: saving conventions with
 * `update_project_instructions` answers a request the view read as a planner.
 */
function deliverableGateInput(
  snapshotFamily: DeliverableFamily | undefined,
  history: ProviderMessage[]
): { deliverableFamily?: DeliverableFamily; actedThisRequest?: boolean } {
  const family = deliverableGateFamily(snapshotFamily);
  if (!family) return {};
  const tool = deliverableFamilyTool(family);
  return {
    deliverableFamily: family,
    actedThisRequest: historyExecutedToolSinceLastUser(
      history,
      (call) =>
        call.function.name === tool ||
        !toolCallDeclaredReadOnly(call.function.name, call.function.arguments)
    )
  };
}

/** Pure decision context for the gate pipeline; the detour redirect shares its precomputed signals. */
export function buildTextOnlyGateContext(
  host: Pick<
    OrchestratorHost,
    "loopGuard" | "registry" | "responseMode" | "subAgentHandler" | "workspaceRoot"
  >,
  tctx: TurnContext,
  answer: FinalizedAnswer,
  history: ProviderMessage[]
): FinalTurnGateContext {
  const { loopCtx, modelProfile } = tctx;
  const { taskHarness } = loopCtx;
  return buildFinalTurnGateContext({
    responseMode: host.responseMode,
    trimmed: answer.text,
    reasoningContent: answer.reasoningContent ?? "",
    consecutiveText: host.loopGuard.getConsecutiveTextOnlyTurns(),
    webIntent: taskHarness.webIntent,
    hasWebSearchTool: host.registry.has("web_search"),
    hasWebCollectTool: host.registry.has("web_fetch"),
    webResearchRanInHistory: historyIncludesWebResearchExecution(history),
    preferredEditFormat: modelProfile.preferredEditFormat,
    offeredToolNames: new Set(host.registry.all().map((tool) => tool.name)),
    ...(taskHarness.actClass ? { actClass: taskHarness.actClass } : {}),
    ...(taskHarness.servingClass ? { servingClass: taskHarness.servingClass } : {}),
    workspaceWritesLanded: loopCtx.filesModifiedThisSession.size > 0,
    toolsRanThisRequest: historyHasToolResultSinceLastUser(history),
    // The run goal is evidence only when the views ran and the act class or
    // the investigate overlay decided it, or the model declared it
    // (`request_run_goal`); otherwise it is the fail-open default `change`.
    ...((taskHarness.semanticViews && taskHarness.runGoalSource !== "default") ||
    loopCtx.runGoalOverrideCount > 0
      ? { runGoal: loopCtx.runGoal }
      : {}),
    ...deliverableGateInput(taskHarness.deliverableFamily, history),
    pendingBackgroundShellTasks: pendingSubmitBackgroundWork(host, tctx),
    documentEvidence: collectSubmitDocumentEvidence(history),
    answerShownToUser: loopCtx.output.answerAwaitingClientCommit && answer.text.length > 0
  });
}

export type TextOnlyRecoveryHost = RunControlHost &
  Pick<
    OrchestratorHost,
    "discardVisibleAssistantTurn" | "emitTurnEndedToClient" | "recordRecovery"
  >;

/**
 * The model narrated a required action without calling its tool: one budget
 * and a required `tool_choice` on the next turn for the whole class (chat and
 * code). Null when the budget is spent — the caller then delivers.
 */
export function recoverTextOnlyAssistantTurn(
  host: TextOnlyRecoveryHost,
  tctx: TurnContext,
  answer: FinalizedAnswer,
  message: string,
  code: string,
  budgetKey = "text_only_tool_plan"
): RecoveryEvent | null {
  const recovery = host.recordRecovery(
    {
      kind: "response_repair",
      subject: "text-only tool plan",
      causeCode: code,
      budgetKey,
      cause: "the assistant narrated a required action without calling its tool",
      remedy: "discard the plan and require the corresponding tool call",
      scope: "submit"
    },
    TEXT_ONLY_TOOL_PLAN_RECOVERY_LIMIT
  );
  if (!recovery.allowed) return null;
  tctx.loopCtx.steering.requireToolChoiceNextTurn();
  // Keeps the visible answer when the user already watched it stream; either
  // way the next turn continues under the control below.
  rollbackAssistantTurnOutput(host, tctx, answer, {
    kind: "text_only_retry",
    auditCode: code,
    expectedToolCall: { forcedToolChoice: tctx.forceRequiredToolChoiceThisTurn }
  });
  // `message` is a rendered RecoveryMode with its own required action and
  // exit condition; wrapping it would state the contract twice in one control.
  setStructuredRunControl(
    host,
    "text-only-recovery",
    { kind: "text", family: "recovery", summary: message },
    { oneShot: true }
  );
  return recovery;
}

export type FinalTurnGateVerdict =
  { kind: "fallthrough" } | { kind: "retry"; recovery: RecoveryEvent } | { kind: "deliver" };

/**
 * Executes the first gate that acts. A `discard_retry` gate whose budget is
 * spent stops intercepting and later gates decide (fail open — a heuristic
 * must not hold the run hostage); an exhausted plan recovery delivers.
 */
export function runFinalTurnGates(
  host: TextOnlyRecoveryHost & Pick<OrchestratorHost, "recoveryCount">,
  tctx: TurnContext,
  answer: FinalizedAnswer,
  gateCtx: FinalTurnGateContext
): FinalTurnGateVerdict {
  for (const gate of FINAL_TURN_GATES) {
    if (
      resolveEffectiveStrictness({
        domain: "recovery",
        strictnessClass: gate.strictnessClass,
        servingClass: gateCtx.servingClass ?? "local_fragile",
        evidenceLive: true
      }) === "off"
    ) {
      continue;
    }
    // A gate whose steer is spent has said its piece: the answer that follows
    // (a correction note quoting the figures it named) is not judged by it again.
    const budgetKey = `final_turn_gate:${gate.id}`;
    const limit = gate.maxRetries ?? FINAL_TURN_GATE_RETRY_LIMIT;
    if (host.recoveryCount(budgetKey, "submit") >= limit) continue;
    const action = gate.evaluate(gateCtx);
    if (!action) continue;
    if (action.kind === "deliver") return { kind: "deliver" };
    if (action.kind === "discard_retry") {
      const recovery = host.recordRecovery(
        {
          kind: "response_repair",
          subject: `final-turn gate ${gate.id}`,
          causeCode: action.code,
          budgetKey,
          cause: `final-turn gate ${gate.id} discarded the text-only answer`,
          remedy: "retry the turn under the gate's recovery mode",
          scope: "submit"
        },
        limit
      );
      if (!recovery.allowed) continue;
      rollbackAssistantTurnOutput(host, tctx, answer, {
        kind: "text_only_retry",
        auditCode: action.code
      });
      // `controlMessage` is a rendered RecoveryMode (final-turn-gates.ts), as
      // in `recoverTextOnlyAssistantTurn`.
      setStructuredRunControl(
        host,
        action.controlKey,
        { kind: "text", family: "recovery", summary: action.controlMessage },
        { oneShot: true }
      );
      return { kind: "retry", recovery };
    }
    const recovery = recoverTextOnlyAssistantTurn(host, tctx, answer, action.message, action.code);
    return recovery ? { kind: "retry", recovery } : { kind: "deliver" };
  }
  return { kind: "fallthrough" };
}
