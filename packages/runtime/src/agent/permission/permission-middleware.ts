import type { PermissionDecisionSink } from "./permission-user-ask.js";
import { withOfferedHosts } from "./permission-network-offer.js";
import {
  createSessionShellGrants,
  type SessionShellGrants
} from "../../permissions/session-shell-grants.js";
import {
  callEscalates,
  widenedRunNote,
  withoutEscalate
} from "../../permissions/session-shell-escalation.js";
import { extractPermissionFacts } from "../../permissions/permission-rules.js";
import {
  assessCall,
  assessedAsks,
  type AssessedCall,
  type AssessmentDeps
} from "./permission-call-assessment.js";
import { currentToolBatch, modeAskMemberOf, type BatchAskPlan } from "./permission-batch-ask.js";
import { withholdDeniedListing } from "./permission-result-filter.js";
import { hopRefusal } from "../../permissions/redirect-admission.js";
import {
  runWithHopAdmission,
  toolCallAborted,
  type HopAdmission
} from "../../utils/tool-call-context.js";
import {
  approvedPrivateNavigationHostsOf,
  withPrivateNavigationApproval
} from "../../tools/approval/private-navigation.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolMiddleware, ToolRunner } from "../tool-middleware.js";
import type {
  PermissionPolicyEngine,
  PolicyEvaluation,
  RiskTier
} from "../../permissions/policy-engine.js";
import { SHELL_WRITE_TOOLS } from "../../tools/tool-effects.js";
import { formatPermissionRejection } from "../../permissions/permission-resolution.js";
import type { PermissionAskHostContext } from "./permission-ask-policy.js";
import type { UntrustedFlowCheck } from "../provenance/data-flow-ask.js";
import type { PermissionController } from "./permission-ask-types.js";
import {
  askUserBeforeRun,
  gateSettingsAllowedShell,
  type OpenedSandbox
} from "./permission-user-ask.js";
import { runAllowedCommand } from "../../workspace/host-git.js";
import { withOneRunWidening } from "../../tools/approval/one-run-widening.js";

/**
 * Past the plane, a navigation to a device on the user's network is approved (a
 * host rule, the open page's own host, or the user's answer), and the approval
 * travels with the call.
 */
function runPastThePlane(
  toolCall: ProviderToolCall,
  judged: ProviderToolCall,
  hostContext: PermissionAskHostContext | undefined,
  next: ToolRunner,
  owedAsk: { run: <T>(fn: () => Promise<T>) => Promise<T> } | undefined,
  workspaceRoot: string | undefined
): ReturnType<ToolRunner> {
  const hosts = approvedPrivateNavigationHostsOf(
    judged.function.name,
    judged.function.arguments,
    hostContext?.browserPage?.url,
    workspaceRoot
  );
  const run = () => withPrivateNavigationApproval(hosts, () => next(toolCall));
  return owedAsk ? owedAsk.run(run) : run();
}

/**
 * "Always allow this folder" came back from the dialog. The host persists it
 * and seeds the engine with an `allow` rule for that prefix, scoped to the
 * access the question covered (a read remember never becomes write consent).
 */
type RememberPathSink = (event: {
  pathPrefix: string;
  tool: string;
  access: "read" | "write";
}) => void;

/**
 * Dynamic names (bridged `mcp_*`) that cannot live in DEFAULT_TOOL_RISK_MAP.
 * Consulted only when the static map has no entry.
 */
type DynamicToolRisk = (
  toolName: string,
  context?: { isMcpToolReadOnly?: (toolName: string) => boolean }
) => RiskTier | undefined;

/**
 * Live sandbox / allowlist / auto-approve facts. When set, RiskTier "ask"
 * is preflighted here so OS-sandbox auto-allow never parks a dialog.
 */
type AskContextSource = () => PermissionAskHostContext;

/**
 * A PreToolUse hook of the user's own file (`<configDir>/hooks.json` —
 * never a repository, imported Claude, plugin or skill hook; see
 * `ProjectHookRunner.run`) answered `allow` for this call id: it counts like
 * a settings allow rule — deny rules (matched per shell segment), plan mode,
 * consent-bearing writes and a flagged (destructive / secret) shell command
 * still win.
 */
type HookAllowance = (toolCallId: string, finalArguments: string) => boolean;

/**
 * The dialog came back with the settings allow rule the prompt offered
 * (`PermissionResolution.rememberRule`): the host writes it to the user's
 * settings; the engine picks it up on its next settings reload.
 */
type RememberRuleSink = (event: { rule: string; tool: string }) => void;

/**
 * Data-flow provenance: when this call reuses untrusted content at a
 * high-risk sink, return the ask phrase (never a plain allow) — the human
 * answers for it and no allow-rule / auto-approve path may wave it through.
 */
type ProvenanceCheck = UntrustedFlowCheck;

type SuspensionSink = (event: { toolCall: ProviderToolCall; suspended: boolean }) => void;

/** What one gated call reads of the middleware it runs in. */
interface PermissionGate {
  engine: PermissionPolicyEngine;
  deps: AssessmentDeps;
  controller: PermissionController;
  batchPlan: () => BatchAskPlan | undefined;
  onDecision: PermissionDecisionSink | undefined;
  onSuspension: SuspensionSink | undefined;
  onRememberPath: RememberPathSink | undefined;
  onRememberRule: RememberRuleSink | undefined;
}

/** A shell command that runs on an answer or a rule of the user, not on the approval mode alone. */
function allowedByUser(a: AssessedCall, answered: boolean): boolean {
  return (
    SHELL_WRITE_TOOLS.has(a.toolCall.function.name) &&
    (answered || a.evaluation.fromSettingsRule === true)
  );
}

/** Judge the call, ask where the plane owes a question, and only then run it. */
async function runGatedCall(
  gate: PermissionGate,
  next: ToolRunner,
  madeCall: ProviderToolCall
): Promise<string> {
  const { engine, deps, controller, batchPlan } = gate;
  const { onDecision, onSuspension, onRememberPath, onRememberRule } = gate;
  const { sessionGrants } = deps;
  const assessment = await assessCall(deps, madeCall);
  if ("refusal" in assessment) {
    const { toolCall, reason, answer } = assessment.refusal;
    onDecision?.({ toolCall, decision: "deny", reason });
    return answer;
  }
  const a = assessment.assessed;
  const { toolCall, evaluation, workspaceRoot, hostContext } = a;
  let opened: OpenedSandbox | undefined;
  let answered = false;
  if (assessedAsks(a)) {
    const answer = await askUserBeforeRun({
      a,
      deps,
      controller,
      plan: batchPlan(),
      onDecision,
      onSuspension,
      onRememberPath,
      onRememberRule
    });
    if (answer.rejection !== undefined) return answer.rejection;
    opened = answer.opened;
    answered = answer.answered === true;
  } else if (evaluation.fromSettingsRule && SHELL_WRITE_TOOLS.has(toolCall.function.name)) {
    const rejection = await gateSettingsAllowedShell({
      toolCall,
      evaluation,
      workspaceRoot,
      hostContext,
      sessionGrants,
      controller,
      onDecision,
      onSuspension
    });
    if (rejection !== undefined) return rejection;
  } else {
    onDecision?.({ toolCall, decision: "allow", reason: evaluation.reason });
  }

  // Proceed to execution.
  opened = withOfferedHosts(opened, a.offeredHosts, sessionGrants);
  const run = admittedRunner(engine, toolCall, a.risk, workspaceRoot, evaluation, next);
  const sent = opened ? withoutEscalate(madeCall) : a.downgraded;
  const judged = sent ?? madeCall;
  const execute = () =>
    withOneRunWidening(opened?.once?.store, () =>
      runPastThePlane(judged, toolCall, hostContext, run, a.owedAsk, workspaceRoot)
    );
  const ran =
    workspaceRoot && allowedByUser(a, answered)
      ? runAllowedCommand(workspaceRoot, execute)
      : execute();
  // A command that never asked to leave ran where it was sent: nothing to explain.
  if (!sent || !callEscalates(madeCall)) return await ran;
  sessionGrants.noteSandboxRun(madeCall.id);
  return widenedRunNote(await ran, sessionGrants, opened?.once?.label);
}

export function createPermissionMiddleware(
  engine: PermissionPolicyEngine,
  host: PermissionController,
  toolRiskMap: Record<string, RiskTier> = {},
  onDecision?: PermissionDecisionSink,
  onSuspension?: SuspensionSink,
  onRememberPath?: RememberPathSink,
  /** Absolute-under-root writes are not outside-workspace; a sub-agent's worktree replaces it per call. */
  sessionWorkspaceRoot?: string,
  /** Live extra folders the user already granted (session working folder). */
  getAllowedPathPrefixes?: () => string[],
  resolveToolRisk?: DynamicToolRisk,
  getPermissionAskContext?: AskContextSource,
  isHookAllowed?: HookAllowance,
  onRememberRule?: RememberRuleSink,
  getUntrustedFlow?: ProvenanceCheck,
  /** Every folder a read may open without a question: grants and readable skill packages. */
  getReadRoots?: () => string[],
  /** Write-access session grants: extra prefixes for the write boundary only. */
  getWriteRoots?: () => string[],
  /** The chat's session grants, shared with its shell executor (sandbox widenings). */
  sharedSessionGrants?: SessionShellGrants,
  /** The chat's session id: an ask's diff resolves anchored edits against its anchors. */
  sessionId?: string
): ToolMiddleware {
  const sessionGrants = sharedSessionGrants ?? createSessionShellGrants();
  const controller = unlessStopped(host);
  const deps: AssessmentDeps = {
    engine,
    toolRiskMap,
    resolveToolRisk,
    sessionWorkspaceRoot,
    getAllowedPathPrefixes,
    getPermissionAskContext,
    isHookAllowed,
    getUntrustedFlow,
    getReadRoots,
    getWriteRoots,
    sessionGrants,
    sessionId
  };
  // Only a controller that parks a group question may answer for several calls.
  const batchPlan = (): BatchAskPlan | undefined => {
    const batch = controller.parksBatches ? currentToolBatch() : undefined;
    return batch && { batch, assessLater: (call) => modeAskMemberOf(deps, call) };
  };
  const gate: PermissionGate = {
    engine,
    deps,
    controller,
    batchPlan,
    onDecision,
    onSuspension,
    onRememberPath,
    onRememberRule
  };
  return (next: ToolRunner): ToolRunner =>
    (madeCall: ProviderToolCall) =>
      runGatedCall(gate, next, madeCall);
}

/** The runner a permitted call goes through: redirect hops are judged, a denied listing is withheld. */
function admittedRunner(
  engine: PermissionPolicyEngine,
  toolCall: ProviderToolCall,
  risk: RiskTier,
  workspaceRoot: string | undefined,
  evaluation: PolicyEvaluation,
  next: ToolRunner
): ToolRunner {
  const admitHop = redirectAdmission(engine, toolCall, risk, workspaceRoot, evaluation);
  return (call) => {
    // The stop may have fallen while the call was judged or its question was open.
    if (toolCallAborted()) return Promise.resolve(formatPermissionRejection("cancelled"));
    return runWithHopAdmission(admitHop, async () =>
      withholdDeniedListing(engine, toolCall, workspaceRoot, await next(call))
    );
  };
}

/** A stopped call parks no question: the stop has already drained the ones that were open. */
function unlessStopped(controller: PermissionController): PermissionController {
  return {
    ...(controller.parksBatches ? { parksBatches: true as const } : {}),
    ask: (...question) =>
      toolCallAborted()
        ? Promise.resolve({ allowed: false as const, code: "cancelled" as const })
        : controller.ask(...question)
  };
}

/**
 * The judgment a fetch's redirect hops get: the call's own rules evaluated on
 * the hop URL and compared with the verdict that admitted the call
 * (`hopRefusal`). A call that names no URL has no hop to judge.
 */
function redirectAdmission(
  engine: PermissionPolicyEngine,
  toolCall: ProviderToolCall,
  risk: RiskTier,
  workspaceRoot: string | undefined,
  original: PolicyEvaluation
): HopAdmission {
  const toolName = toolCall.function.name;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName });
  const callUrls = extractPermissionFacts(toolName, args).urls ?? [];
  return (hopUrl) => {
    if (callUrls.length === 0) return undefined;
    const hop = engine.evaluate({
      tool: toolName,
      risk,
      ...(workspaceRoot ? { workspaceRoot } : {}),
      facts: { toolName, url: hopUrl, urls: [hopUrl] }
    });
    return hopRefusal({ original, hop, hopUrl, callUrls });
  };
}
