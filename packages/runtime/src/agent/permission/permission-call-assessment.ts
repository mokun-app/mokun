/**
 * What the permission plane concludes about one call before it asks anyone:
 * the judged call, its policy and path-boundary verdicts, the owed and
 * data-flow asks, and the ask preflight. One owner for the question, so the
 * middleware that parks it and the batch that groups it read the same answer.
 */

import { hostContextForCall } from "./permission-browser-ask.js";
import { withCommitConsent } from "./permission-commit-ask.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import {
  chatShellSandboxFacts,
  downgradedEscalation
} from "../../permissions/session-shell-escalation.js";
import { type SessionShellGrants } from "../../permissions/session-shell-grants.js";
import { withWorkflowSteps } from "../../tools/browser-pane/browser-pane-permission.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import {
  DEFAULT_APPROVAL_MODE,
  planModeRefusal,
  type ApprovalMode
} from "../../permissions/approval-mode.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type {
  PermissionPolicyEngine,
  PolicyEvaluation,
  RiskTier
} from "../../permissions/policy-engine.js";
import type { PathBoundaryVerdict } from "../policy/path-boundary-policy.js";
import {
  callRiskOf,
  denialOf,
  evaluateToolCall,
  mcpAskFacts
} from "./permission-call-evaluation.js";
import { callPathSubject, resolveWriteReadBoundary } from "./permission-call-subject.js";
import {
  resolvePermissionAskPreflight,
  type PermissionAskHostContext,
  type PermissionAskPreflight
} from "./permission-ask-policy.js";
import type { PermissionRememberRule } from "./permission-ask-types.js";
import type { UntrustedFlowCheck } from "../provenance/data-flow-ask.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { askPhrases, owedAskOf, type OwedAsk } from "./permission-owed-asks.js";
import { refusedRemovalAsk } from "./permission-refused-removal.js";
import { callSubjectPhrase } from "./permission-ask-subject.js";
import { refusedReadDenial } from "./permission-refused-read.js";
import { pathPrefixForRemembering } from "./permission-remember-prefix.js";
import { PACKAGE_DOWNLOADS } from "../../sandbox/network-policy.js";
import { networkOfferedWith } from "./permission-network-offer.js";
import { commandReadBoundary, escalatesToChangeClosedPath } from "./permission-command-reads.js";

/** What an assessment reads beyond the call: the engine, the host's live facts and the chat's grants. */
export interface AssessmentDeps {
  engine: PermissionPolicyEngine;
  toolRiskMap: Record<string, RiskTier>;
  resolveToolRisk: Parameters<typeof callRiskOf>[3];
  sessionWorkspaceRoot: string | undefined;
  getAllowedPathPrefixes: (() => string[]) | undefined;
  getPermissionAskContext: (() => PermissionAskHostContext) | undefined;
  isHookAllowed: ((toolCallId: string, finalArguments: string) => boolean) | undefined;
  getUntrustedFlow: UntrustedFlowCheck | undefined;
  getReadRoots: (() => string[]) | undefined;
  getWriteRoots: (() => string[]) | undefined;
  sessionGrants: SessionShellGrants;
  /** Session whose read state and anchors the chat's edits address. */
  sessionId?: string | undefined;
}

export interface AssessedCall {
  madeCall: ProviderToolCall;
  /** The call with a sandbox escalation the chat's grants already cover removed; undefined when untouched. */
  downgraded: ProviderToolCall | undefined;
  /** The call as the plane judges it. */
  toolCall: ProviderToolCall;
  risk: RiskTier;
  workspaceRoot: string | undefined;
  hostContext: PermissionAskHostContext | undefined;
  approvalMode: ApprovalMode;
  targetPath: string | undefined;
  subjectAccess: "read" | "write";
  owedAsk: OwedAsk | undefined;
  untrustedFlowPhrase: DisplayPhrase | undefined;
  /** The chat-scoped answer the owed ask offers, when nothing else forces the dialog's reason. */
  owedChatRule?: PermissionRememberRule;
  evaluation: PolicyEvaluation;
  boundary: PathBoundaryVerdict | undefined;
  /** Hosts a yes to this call opens with it (`networkOfferedWith`). */
  offeredHosts: string[];
  /** Only its package downloads put the call to the user. */
  asksForPackages: boolean;
}

/** A refusal the plane answers itself (plan mode, a policy or boundary deny): the decision's reason and the call's answer. */
export type Assessment =
  | { refusal: { toolCall: ProviderToolCall; reason: string; answer: string } }
  | { assessed: AssessedCall };

/** Plan mode's refusal of a call that is not declared read-only, or undefined. */
function planRefusalOf(
  approvalMode: ApprovalMode,
  toolCall: ProviderToolCall,
  hostContext: PermissionAskHostContext | undefined
): string | undefined {
  const { name, arguments: args } = toolCall.function;
  return planModeRefusal(
    approvalMode,
    name,
    args,
    hostContext?.isMcpToolReadOnly ? { isMcpToolReadOnly: hostContext.isMcpToolReadOnly } : {}
  );
}

/** A `run_workflow` call as the plane judges it: with the stored steps in its arguments. */
async function judgedCall(
  call: ProviderToolCall,
  workspaceRoot: string | undefined
): Promise<ProviderToolCall> {
  if (call.function.name !== "browser") return call;
  const args = parseNormalizedToolArguments(call.function.arguments ?? "", { toolName: "browser" });
  const judged = await withWorkflowSteps(args, workspaceRoot);
  return judged === args
    ? call
    : { ...call, function: { ...call.function, arguments: JSON.stringify(judged) } };
}

/** The reasons beyond the rules that put a call to the user: owed asks (`permission-owed-asks.ts`) and data flow. */
async function forcedReasonsOf(
  deps: AssessmentDeps,
  call: Pick<AssessedCall, "toolCall" | "risk" | "evaluation" | "hostContext" | "workspaceRoot">
): Promise<
  Pick<
    AssessedCall,
    "owedAsk" | "untrustedFlowPhrase" | "owedChatRule" | "offeredHosts" | "asksForPackages"
  >
> {
  const { toolCall, risk, evaluation, hostContext, workspaceRoot } = call;
  const { sessionGrants } = deps;
  const { name, arguments: args } = toolCall.function;
  const mcp = mcpAskFacts(name, hostContext, sessionGrants, evaluation);
  const owedAsk =
    refusedRemovalAsk(toolCall, sessionGrants.refusedCommands) ??
    owedAskOf(
      name,
      args,
      workspaceRoot,
      risk,
      mcp,
      sessionGrants.refusedHosts(),
      hostContext?.pullRequestPush
    );
  const { hosts: offeredHosts, asksForPackages } = networkOfferedWith(
    toolCall,
    evaluation,
    sessionGrants,
    hostContext,
    workspaceRoot
  );
  // A yes that opens hosts is judged as what it is: a run with the network open.
  const flowPhrase = await deps.getUntrustedFlow?.(toolCall, {
    ...chatShellSandboxFacts(sessionGrants, hostContext),
    ...(offeredHosts.some((host) => host !== PACKAGE_DOWNLOADS)
      ? { shellSandboxClosed: false, shellNetworkClosed: false }
      : {})
  });
  return {
    owedAsk,
    untrustedFlowPhrase: askPhrases(flowPhrase, owedAsk?.phrase),
    // Data the agent read is behind this call too: the answer stays per call.
    ...(owedAsk?.chatRule && !flowPhrase ? { owedChatRule: owedAsk.chatRule } : {}),
    offeredHosts,
    asksForPackages
  };
}

/** What the host says about the chat, as this call is judged by it. */
const contextOf = (deps: AssessmentDeps, call: ProviderToolCall) =>
  withCommitConsent(hostContextForCall(deps.getPermissionAskContext?.(), call), deps.sessionGrants);

/** The project and every folder open to the chat's reads. */
function openReadRoots(deps: AssessmentDeps, workspaceRoot: string | undefined): string[] {
  return [
    ...(workspaceRoot ? [workspaceRoot] : []),
    ...(deps.getAllowedPathPrefixes?.() ?? []),
    ...(deps.getReadRoots?.() ?? [])
  ];
}

/**
 * Judge one call: plan mode, owed and data-flow asks, the policy verdict and
 * the path boundary. Records nothing; the caller reports the decision.
 */
export async function assessCall(
  deps: AssessmentDeps,
  madeCall: ProviderToolCall
): Promise<Assessment> {
  const workspaceRoot = currentToolWorkspace()?.root ?? deps.sessionWorkspaceRoot;
  const hostContext = contextOf(deps, madeCall);
  const openRoots = openReadRoots(deps, workspaceRoot);
  const needsToLeave = escalatesToChangeClosedPath(madeCall, hostContext, workspaceRoot, openRoots);
  const downgraded = downgradedEscalation(madeCall, deps.sessionGrants, hostContext, needsToLeave);
  const toolCall = await judgedCall(downgraded ?? madeCall, workspaceRoot);
  const toolName = toolCall.function.name;
  const risk = callRiskOf(
    toolCall,
    workspaceRoot,
    deps.toolRiskMap,
    deps.resolveToolRisk,
    hostContext
  );
  // The write target and every path the call touches (`pathPrefix` rules must cover all).
  const { targetPath, readPaths, subject, subjectAccess } = callPathSubject(
    toolName,
    toolCall.function.arguments
  );
  const approvalMode = hostContext?.approvalMode ?? DEFAULT_APPROVAL_MODE;
  // Plan mode refuses mutating calls before any rule or dialog.
  const planRefusal = planRefusalOf(approvalMode, toolCall, hostContext);
  if (planRefusal) return { refusal: { toolCall, reason: "plan_mode", answer: planRefusal } };

  const evaluation = evaluateToolCall({
    engine: deps.engine,
    toolCall,
    risk,
    subject,
    targetPath,
    workspaceRoot,
    hostContext,
    approvalMode,
    hookAllowed: deps.isHookAllowed?.(toolCall.id, toolCall.function.arguments) === true
  });
  const reasons = await forcedReasonsOf(deps, {
    toolCall,
    risk,
    evaluation,
    hostContext,
    workspaceRoot
  });
  // Path boundary: this layer owns the ASK. A stored allow-rule wins, except for a
  // consent-bearing config among the write paths (`alwaysAsk`): the user answers that per call.
  const named = resolveWriteReadBoundary({
    toolName,
    toolArgumentsJson: toolCall.function.arguments,
    readPaths,
    storedRuleCoversPaths: evaluation.coversPaths === true,
    workspaceRoot,
    getAllowedPathPrefixes: deps.getAllowedPathPrefixes,
    getReadRoots: deps.getReadRoots,
    getWriteRoots: deps.getWriteRoots
  });
  const boundary = named ?? commandReadBoundary(toolCall, hostContext, workspaceRoot, openRoots);
  const denial =
    denialOf(boundary, evaluation) ??
    refusedReadDenial(deps.sessionGrants.refusedReads, toolCall, boundary, openRoots);
  if (denial) return { refusal: { toolCall, ...denial } };
  return {
    assessed: {
      madeCall,
      downgraded,
      toolCall,
      risk,
      workspaceRoot,
      hostContext,
      approvalMode,
      targetPath,
      subjectAccess,
      evaluation,
      boundary,
      ...reasons
    }
  };
}

/** Whether the call must be put to the user at all: a data-flow hit, a policy ask, a boundary ask or a download. */
export function assessedAsks(a: AssessedCall): boolean {
  return (
    a.untrustedFlowPhrase !== undefined ||
    a.evaluation.decision === "ask" ||
    a.boundary?.decision === "ask" ||
    a.asksForPackages
  );
}

/**
 * A path-boundary ask that only the user answers: a credential read or a
 * consent-bearing write (`alwaysAsk`), and any write outside the workspace.
 * An outside READ of an ordinary file keeps the approval mode's auto-allow.
 */
export function boundaryAskIsForced(
  boundary: PathBoundaryVerdict | undefined,
  access: "read" | "write"
): boolean {
  if (boundary?.decision !== "ask") return false;
  return boundary.alwaysAsk === true || access === "write";
}

/** What the dialog says and which folder it may offer to remember, for one ask. */
function askPresentation(a: AssessedCall): {
  reasonPhrase: DisplayPhrase | undefined;
  reason: string;
  /** Why a call the approval mode would run is asked all the same. */
  whyPhrase?: DisplayPhrase | undefined;
  rememberablePathPrefix?: string;
} {
  const { untrustedFlowPhrase, boundary, targetPath } = a;
  if (untrustedFlowPhrase) {
    // A forced answer also approves the boundary subject, so the dialog names it.
    const phrase =
      boundary?.decision === "ask"
        ? (askPhrases(untrustedFlowPhrase, boundary.messagePhrase) ?? untrustedFlowPhrase)
        : untrustedFlowPhrase;
    return { reasonPhrase: phrase, whyPhrase: phrase, reason: renderBasePhrase(phrase) };
  }
  if (boundary?.decision !== "ask") {
    return { reasonPhrase: undefined, reason: a.evaluation.reason };
  }
  // The path the verdict is about: a batch's outside file, not its first file.
  const subjectPath = boundary.path ?? targetPath;
  const prefix = boundary.alwaysAsk
    ? undefined
    : subjectPath
      ? pathPrefixForRemembering(subjectPath)
      : boundary.rememberPrefix;
  return {
    // The card's title and subtitle name an outside read's folder; its text says what the call does there.
    reasonPhrase:
      prefix && boundary.readPaths && !boundary.opensForCommand
        ? callSubjectPhrase(a.toolCall)
        : boundary.messagePhrase,
    reason: boundary.message,
    ...(prefix ? { rememberablePathPrefix: prefix } : { whyPhrase: boundary.messagePhrase })
  };
}

export interface PreparedAsk {
  reason: string;
  reasonPhrase: DisplayPhrase | undefined;
  rememberablePathPrefix: string | undefined;
  /** Nothing auto-answers it: a data-flow hit, a settings `ask` rule or a boundary ask no mode may answer. */
  forcedDialog: boolean;
  preflight: PermissionAskPreflight;
}

/** The ask preflight of an assessed call: allow, deny, or the question as the dialog shows it. */
export function prepareAsk(deps: AssessmentDeps, a: AssessedCall): PreparedAsk {
  const { toolCall, evaluation, boundary, hostContext, workspaceRoot, approvalMode } = a;
  const { reasonPhrase, whyPhrase, reason, rememberablePathPrefix } = askPresentation(a);
  const ruleForced = evaluation.fromSettingsRule === true && evaluation.decision === "ask";
  const boundaryForced = boundaryAskIsForced(boundary, a.subjectAccess);
  const forcedDialog = a.untrustedFlowPhrase !== undefined || ruleForced || boundaryForced;
  // A settings `ask` rule or a forced boundary ask is the user's per-call decision.
  const owedChatRule = ruleForced || boundaryForced ? undefined : a.owedChatRule;
  const { sessionGrants } = deps;
  const preflight = resolvePermissionAskPreflight({
    toolName: toolCall.function.name,
    toolArgumentsJson: toolCall.function.arguments,
    askReason: reason,
    ...(reasonPhrase ? { askReasonPhrase: reasonPhrase } : {}),
    ...(rememberablePathPrefix ? { rememberPathPrefix: rememberablePathPrefix } : {}),
    workspaceRoot: workspaceRoot ?? "",
    ...(hostContext?.browserPage ? { browserPage: hostContext.browserPage } : {}),
    ...(hostContext?.devServerOrigins ? { devServerOrigins: hostContext.devServerOrigins } : {}),
    ...(hostContext?.ownedResources ? { ownedResources: hostContext.ownedResources } : {}),
    ...(hostContext?.ownScratchFolder ? { ownScratchFolder: hostContext.ownScratchFolder } : {}),
    ...(hostContext?.mcpToolFacts ? { mcpToolFacts: hostContext.mcpToolFacts } : {}),
    ...(hostContext?.mcpToolSentences ? { mcpToolSentences: hostContext.mcpToolSentences } : {}),
    ...(hostContext?.pullRequestPush ? { pullRequestPush: hostContext.pullRequestPush } : {}),
    osSandboxActive: hostContext?.osSandboxActive === true,
    ...(hostContext?.shellReach ? { shellReach: hostContext.shellReach } : {}),
    shellAutoApprove: hostContext?.shellAutoApprove === true,
    allowedCommands: hostContext?.allowedCommands ?? [],
    ...(hostContext?.shippedEverywhere ? { shippedEverywhere: hostContext.shippedEverywhere } : {}),
    ...(hostContext?.generalChats ? { generalChats: true } : {}),
    approvalMode,
    ...(hostContext?.commitsAllowed ? { commitsAllowed: true } : {}),
    forced: forcedDialog,
    ...(owedChatRule ? { owedChatRule } : {}),
    pathRulesGuardReads: workspaceRoot !== undefined && deps.engine.guardsPaths(workspaceRoot),
    sessionEscalationPrefixes: sessionGrants.prefixes(),
    sessionGitGrants: sessionGrants.gitGrants(),
    sessionMcpGrants: sessionGrants.mcpGrants(),
    sessionBrowserSites: [...sessionGrants.browserSites],
    pendingSandboxWidening: (command) => sessionGrants.pending(command),
    refusedBefore: (command) => sessionGrants.refusedCommands.covers(command),
    offeredHosts: a.offeredHosts,
    ...(a.asksForPackages ? { asksForPackages: true } : {}),
    ...(boundary?.opensForCommand ? { opensFolders: true } : {}),
    credentialWidened: sessionGrants.granted().credentialFiles.length > 0
  });
  if (preflight.kind === "ask") {
    const refused = sessionGrants.refusedCommands.covers(preflight.prompt.command);
    const why = whyPhrase ?? (refused ? phrase("ask.card.refused_before") : undefined);
    if (why) preflight.prompt.whyPhrase = why;
  }
  return { reason, reasonPhrase, rememberablePathPrefix, forcedDialog, preflight };
}
