import { extractPermissionFacts } from "../../permissions/permission-rules.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { RULE_REFUSED_NEXT_STEP } from "../../permissions/permission-resolution.js";
import { approvalModeRequiresAsk, type ApprovalMode } from "../../permissions/approval-mode.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type {
  PermissionPolicyEngine,
  PolicyEvaluation,
  RiskTier
} from "../../permissions/policy-engine.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import type { PathBoundaryVerdict } from "../policy/path-boundary-policy.js";
import { resolveToolCallRisk } from "../turn/tool-call/tool-risk-map.js";
import type { PermissionAskHostContext } from "./permission-ask-policy.js";
import { gitCallIsInertLocalCommit } from "./permission-owed-asks.js";

/**
 * The call's risk tier: a read-only action of a selector frontdoor (git status)
 * is low, and so is a local commit whose git starts nothing the repository names.
 */
export function callRiskOf(
  toolCall: ProviderToolCall,
  workspaceRoot: string | undefined,
  toolRiskMap: Record<string, RiskTier>,
  resolveToolRisk:
    | ((
        toolName: string,
        context?: { isMcpToolReadOnly?: (toolName: string) => boolean }
      ) => RiskTier | undefined)
    | undefined,
  hostContext: PermissionAskHostContext | undefined
): RiskTier {
  const { name, arguments: args } = toolCall.function;
  if (hostContext?.commitsAllowed && gitCallIsInertLocalCommit(name, args, workspaceRoot)) {
    return "low";
  }
  return (
    resolveToolCallRisk(name, args, toolRiskMap) ?? resolveToolRisk?.(name, hostContext) ?? "medium"
  );
}

/** A boundary or policy deny: the decision's reason and the call's answer; undefined when neither denies. */
export function denialOf(
  boundary: PathBoundaryVerdict | undefined,
  evaluation: PolicyEvaluation
): { reason: string; answer: string } | undefined {
  if (boundary?.decision === "deny") return { reason: boundary.message, answer: boundary.message };
  if (evaluation.decision === "deny") {
    return {
      reason: evaluation.reason,
      answer: `[permission denied] ${evaluation.reason}\n${RULE_REFUSED_NEXT_STEP}`
    };
  }
  return undefined;
}

/** Stands for the PreToolUse hook that allowed a call, where a rule would be named. */
const HOOK_RULE_ID = "hook:PreToolUse";

/**
 * The engine's verdict for one call. `ask` mode turns an allow the risk map
 * granted into an ask (an explicit rule wins); a PreToolUse hook of the user's
 * own layers turns a default ask into an allow, never an ask a rule raised.
 */
export function evaluateToolCall(input: {
  engine: PermissionPolicyEngine;
  toolCall: ProviderToolCall;
  risk: RiskTier;
  subject: { path: string; paths: readonly string[]; access: "read" | "write" } | undefined;
  targetPath: string | undefined;
  workspaceRoot: string | undefined;
  hostContext: PermissionAskHostContext | undefined;
  approvalMode: ApprovalMode;
  hookAllowed: boolean;
}): PolicyEvaluation {
  const { toolCall, targetPath, workspaceRoot, hostContext, approvalMode } = input;
  const toolName = toolCall.function.name;
  const raw = input.engine.evaluate({
    tool: toolName,
    risk: input.risk,
    ...(input.subject ?? {}),
    ...(workspaceRoot ? { workspaceRoot: workspaceRoot } : {}),
    facts: extractPermissionFacts(
      toolName,
      parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName }),
      targetPath ? [targetPath] : [],
      {
        ...(hostContext?.browserPage ? { browserPageUrl: hostContext.browserPage.url } : {}),
        ...(workspaceRoot ? { workspaceRoot } : {})
      }
    )
  });
  const modeEvaluation =
    raw.decision === "allow" &&
    raw.matchedRuleId === undefined &&
    approvalModeRequiresAsk(approvalMode, toolName, toolCall.function.arguments)
      ? {
          ...raw,
          decision: "ask" as const,
          reason: "approval mode: ask before edits",
          byApprovalMode: true
        }
      : raw;
  // A hook answers the risk-default and approval-mode asks only: a rule that
  // asked (settings `ask`, an opaque command line no rule can check) stands.
  return modeEvaluation.decision === "ask" &&
    modeEvaluation.matchedRuleId === undefined &&
    input.hookAllowed
    ? {
        decision: "allow" as const,
        matchedRuleId: HOOK_RULE_ID,
        reason: "PreToolUse hook allowed the call",
        fromSettingsRule: true,
        coversPaths: true
      }
    : modeEvaluation;
}

/**
 * What an owed ask reads of a bridged tool: its declared facts, and whether the
 * user already said yes — for this chat, or with a permission rule of theirs
 * (`mcp__<server>__*`; a repository's allow rules never reach the evaluation).
 */
export function mcpAskFacts(
  toolName: string,
  hostContext: PermissionAskHostContext | undefined,
  sessionGrants: SessionShellGrants,
  evaluation: PolicyEvaluation
) {
  const isAllowedByRule =
    evaluation.decision === "allow" &&
    evaluation.fromSettingsRule === true &&
    evaluation.matchedRuleId !== HOOK_RULE_ID;
  return toolName.startsWith("mcp_")
    ? {
        facts: hostContext?.mcpToolFacts?.(toolName),
        isGranted: isAllowedByRule || sessionGrants.mcpGrants().includes(toolName)
      }
    : undefined;
}
