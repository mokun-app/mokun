import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { createPermissionMiddleware } from "../permission/permission-middleware.js";
import {
  withShellReach,
  type PermissionAskHostContext
} from "../permission/permission-ask-policy.js";
import { assessUntrustedFlowAskReason } from "../provenance/data-flow-ask.js";
import { HELD_BY_SANDBOX_REASON } from "../provenance/shell-high-risk-action.js";
import { type HighRiskAssessment } from "../provenance/high-risk-action-guard.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { resolveToolRiskMapForWriteReview } from "../turn/tool-call/tool-risk-map.js";
import type { AgentOrchestratorConfig } from "./types.js";
import { askPhrases } from "../permission/permission-owed-asks.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { displayInline } from "../../utils/skill-hook-display.js";
import type { RunHandleHost } from "./host-run-state.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";
import { type OrchestratorBootstrapTarget } from "./instance-bootstrap-types.js";

/** The host's ask context with the reach of this chat's shell: its working folder and granted write folders. */
function hostContextWithShellReach(
  getContext: () => PermissionAskHostContext,
  config: Pick<AgentOrchestratorConfig, "getWorkingFolder" | "getWriteRoots">
): () => PermissionAskHostContext {
  return () => {
    const folder = config.getWorkingFolder?.();
    return withShellReach(getContext(), folder ? [folder] : [], config.getWriteRoots?.());
  };
}

/** Trace sink for one data-flow decision on a call: asked of the user, or held by the closed OS sandbox. */
function flowDecisionRecorder(
  target: Pick<OrchestratorBootstrapTarget, "traceRecorder"> & SubmitInputHost<"traceSubmitId">,
  toolCall: ProviderToolCall,
  decision: "ask" | "pass"
): (hit: { subject: string; assessment: HighRiskAssessment }) => void {
  return ({ subject, assessment }) =>
    target.traceRecorder?.record({
      type: "policy_decision",
      submitId: target.submitInput.traceSubmitId,
      callId: toolCall.id,
      toolName: toolCall.function.name,
      layer: "guard",
      decision,
      guardId: "untrusted_content_in_high_risk_action",
      subject,
      reason:
        decision === "ask" ? "action reuses externally sourced content" : HELD_BY_SANDBOX_REASON,
      artifactId: "untrusted_content_in_high_risk_action",
      overlapRatio: assessment.overlapRatio,
      ...(assessment.semanticOverlap !== undefined
        ? { semanticOverlap: assessment.semanticOverlap }
        : {}),
      sourceProvenanceClass: assessment.sourceProvenanceClass
    });
}

type PermissionWiringTarget = Pick<
  OrchestratorBootstrapTarget,
  | "middlewares"
  | "traceRecorder"
  | "policyEngine"
  | "history"
  | "untrustedContentLedger"
  | "workspaceRoot"
> &
  RunHandleHost<"activeLoopCtx"> &
  SubmitInputHost<"traceSubmitId">;

/** A permission answer settles the call's content offer and lands on the guard plane and the trace. */
function recordPermissionDecision(
  target: PermissionWiringTarget,
  {
    toolCall,
    decision,
    reason
  }: { toolCall: ProviderToolCall; decision: "ask" | "allow" | "deny"; reason: string }
): void {
  const ledger = target.untrustedContentLedger;
  if (reason === "user-approved") ledger.settleOffer(toolCall.id, true);
  else if (decision === "deny") ledger.settleOffer(toolCall.id, false);
  // The `permission_gate` guard puts the one plane where a human is in the
  // loop into the policy layer too: a `GuardIncident` and a trace row that joins with the guard
  // decisions around it. Like `path_boundary`, the middleware still OWNS
  // the answer, the engine just gets to see it.
  const guardDecision = target.policyEngine?.evaluate({
    guardId: "permission_gate",
    subject: toolCall.function.name,
    refusal: { code: "permission_gate", body: reason },
    permission: { reason }
  });
  const subAgent = currentSubAgentWorker();
  target.traceRecorder?.record({
    type: "policy_decision",
    submitId: target.submitInput.traceSubmitId,
    callId: toolCall.id,
    toolName: toolCall.function.name,
    ...(subAgent ? { agentId: subAgent.id } : {}),
    layer: "permission",
    decision: decision === "ask" ? "await_authorization" : decision,
    reason,
    ...(guardDecision ? { guardId: guardDecision.guardId } : {}),
    ...(guardDecision?.incident ? { incident: guardDecision.incident.reason } : {})
  });
}

const MAX_HOOK_REASON_CHARS = 400; // @provenance cap

/** The question a PreToolUse hook raised, with its own reason below. */
function hookAskPhrase(reason: string | undefined): DisplayPhrase | undefined {
  if (reason === undefined) return undefined;
  return askPhrases(
    phrase("ask.hook.confirm"),
    reason.trim() ? textPhrase(displayInline(reason, MAX_HOOK_REASON_CHARS)) : undefined
  );
}

export function wirePermissionMiddleware(
  target: PermissionWiringTarget,
  config: AgentOrchestratorConfig,
  hooks: { onSuspend: (toolCallId: string) => void; onResume: (toolCallId: string) => void }
): void {
  if (!config.permissionPolicy || !config.permissionController) return;
  const riskMap = resolveToolRiskMapForWriteReview(config.writeReviewMode);
  const ledger = target.untrustedContentLedger;
  target.middlewares.push(
    createPermissionMiddleware(
      config.permissionPolicy,
      config.permissionController,
      riskMap,
      (event) => recordPermissionDecision(target, event),
      ({ toolCall, suspended }) => {
        if (suspended) hooks.onSuspend(toolCall.id);
        else hooks.onResume(toolCall.id);
      },
      ({ pathPrefix, access }) => config.onRememberPermissionPath?.(pathPrefix, access),
      config.workspaceRoot,
      config.getWorkingFolder
        ? () => {
            const folder = config.getWorkingFolder?.();
            return folder ? [folder] : [];
          }
        : undefined,
      config.resolveToolRisk,
      config.getPermissionAskContext &&
        hostContextWithShellReach(config.getPermissionAskContext, config),
      config.hookRunner || config.isCallApproved
        ? (toolCallId, args) =>
            config.isCallApproved?.(toolCallId) === true ||
            config.hookRunner?.hookAllowed(toolCallId, args) === true
        : undefined,
      ({ rule }) => config.onRememberPermissionRule?.(rule),
      async (
        toolCall: ProviderToolCall,
        { shellSandboxClosed, shellNetworkClosed, ownServerOrigins }
      ) => {
        const flow = await assessUntrustedFlowAskReason({
          ledger,
          provider: provenanceEmbeddingProvider(),
          trustedMessages: target.history.getHistory(),
          toolCall,
          shellSandboxClosed,
          shellNetworkClosed,
          ownServerOrigins,
          grantedHosts: config.sessionShellGrants?.granted().hosts ?? [],
          workspaceRoot: currentToolWorkspace()?.root ?? target.workspaceRoot,
          onAsk: flowDecisionRecorder(target, toolCall, "ask"),
          onHeld: flowDecisionRecorder(target, toolCall, "pass")
        });
        return askPhrases(hookAskPhrase(config.hookRunner?.hookAsk(toolCall.id)), flow);
      },
      config.getReadRoots,
      config.getWriteRoots,
      config.sessionShellGrants,
      config.sessionId
    )
  );
}
