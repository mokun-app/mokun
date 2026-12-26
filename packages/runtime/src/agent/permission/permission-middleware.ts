import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import {
  createSessionShellGrants,
  type SessionShellGrants
} from "../../permissions/session-shell-grants.js";
import { widenedRunNote, withoutEscalate } from "../../permissions/session-shell-escalation.js";
import { parseWideningRule } from "../../permissions/session-shell-rules.js";
import { extractPermissionFacts } from "../../permissions/permission-rules.js";
import {
  assessCall,
  assessedAsks,
  prepareAsk,
  type AssessedCall,
  type AssessmentDeps
} from "./permission-call-assessment.js";
import {
  askModeBatch,
  currentToolBatch,
  groupedAsk,
  modeAskMemberOf,
  modeOnlySubject,
  type BatchAskPlan,
  type ModeAskMember
} from "./permission-batch-ask.js";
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
import {
  formatPermissionRejection,
  normalizePermissionResolution,
  type PermissionResolution
} from "../../permissions/permission-resolution.js";
import {
  resolvePermissionAskPreflight,
  type PermissionAskHostContext,
  type PermissionAskPrompt,
  type PermissionRememberRule
} from "./permission-ask-policy.js";
import type { UntrustedFlowCheck } from "../provenance/data-flow-ask.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";

/**
 * Controller used by the middleware to resolve "ask" decisions with the user.
 */
export interface PermissionController {
  /**
   * The controller parks one question for several calls (`context.batch`) and
   * answers each of them with it. Without it every call asks for itself.
   */
  readonly parksBatches?: true;
  ask(
    toolCall: ProviderToolCall,
    reason: string,
    lifecycle: { suspend(): void; resume(): void } | undefined,
    context: {
      /**
       * Folder the dialog may offer as "always allow" — set only for a write
       * that left the workspace, which is the case the threat model wants
       * answerable once rather than on every call.
       */
      rememberablePathPrefix?: string;
      /** The sub-agent that made the call — the dialog names it. */
      requestedBy?: { id: string; name: string };
      /** A settings `ask` rule matched: show the dialog even where auto-approval would apply. */
      forceDialog?: boolean;
      /** The catalog phrase behind `reason` (path-boundary asks), for the dialog's UI language. */
      reasonPhrase?: DisplayPhrase;
      /**
       * The plane's own question for this call — its text, safety verdict and
       * the answers it offers (a sandbox widening, a chat grant). A dialog shows
       * it as it is: re-deriving it without the chat's grants offered other answers.
       */
      prompt: PermissionAskPrompt;
      /** The approval mode alone asks (accept-edits would run the call): the dialog may offer switching the chat to it. */
      modeOnly?: true;
      /** One question for these calls (the first is `toolCall`); `prompt` already lists them. */
      batch?: { toolCallIds: string[] };
    }
  ): Promise<boolean | PermissionResolution>;
}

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

export function createPermissionMiddleware(
  engine: PermissionPolicyEngine,
  host: PermissionController,
  toolRiskMap: Record<string, RiskTier> = {},
  onDecision?: (event: {
    toolCall: ProviderToolCall;
    decision: "ask" | "allow" | "deny";
    reason: string;
  }) => void,
  onSuspension?: (event: { toolCall: ProviderToolCall; suspended: boolean }) => void,
  /**
   * "Always allow this folder" came back from the dialog. The host persists it
   * and seeds the engine with an `allow` rule for that prefix, scoped to the
   * access the question covered (a read remember never becomes write consent).
   */
  onRememberPath?: (event: { pathPrefix: string; tool: string; access: "read" | "write" }) => void,
  /** Absolute-under-root writes are not outside-workspace; a sub-agent's worktree replaces it per call. */
  sessionWorkspaceRoot?: string,
  /** Live extra folders the user already granted (session working folder). */
  getAllowedPathPrefixes?: () => string[],
  /**
   * Dynamic names (bridged `mcp_*`) that cannot live in DEFAULT_TOOL_RISK_MAP.
   * Consulted only when the static map has no entry.
   */
  resolveToolRisk?: (
    toolName: string,
    context?: { isMcpToolReadOnly?: (toolName: string) => boolean }
  ) => RiskTier | undefined,
  /**
   * Live sandbox / allowlist / auto-approve facts. When set, RiskTier "ask"
   * is preflighted here so OS-sandbox auto-allow never parks a dialog.
   */
  getPermissionAskContext?: () => PermissionAskHostContext,
  /**
   * A PreToolUse hook of the user's own layers (managed / user hooks file —
   * never a repository, imported Claude, plugin or skill hook; see
   * `ProjectHookRunner.run`) answered `allow` for this call id: it counts like
   * a settings allow rule — deny rules (matched per shell segment), plan mode,
   * consent-bearing writes and a flagged (destructive / secret) shell command
   * still win.
   */
  isHookAllowed?: (toolCallId: string, finalArguments: string) => boolean,
  /**
   * The dialog came back with the settings allow rule the prompt offered
   * (`PermissionResolution.rememberRule`): the host writes it to the user's
   * settings; the engine picks it up on its next settings reload.
   */
  onRememberRule?: (event: { rule: string; tool: string }) => void,
  /**
   * Data-flow provenance: when this call reuses untrusted content at a
   * high-risk sink, return the ask phrase (never a plain allow) — the human
   * answers for it and no allow-rule / auto-approve path may wave it through.
   */
  getUntrustedFlow?: UntrustedFlowCheck,
  /** Every folder a read may open without a question: grants and readable skill packages. */
  getReadRoots?: () => string[],
  /** Write-access session grants: extra prefixes for the write boundary only. */
  getWriteRoots?: () => string[],
  /** The chat's session grants, shared with its shell executor (sandbox widenings). */
  sharedSessionGrants?: SessionShellGrants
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
    sessionGrants
  };
  // Only a controller that parks a group question may answer for several calls.
  const batchPlan = (): BatchAskPlan | undefined => {
    const batch = controller.parksBatches ? currentToolBatch() : undefined;
    return batch && { batch, assessLater: (call) => modeAskMemberOf(deps, call) };
  };
  return (next: ToolRunner): ToolRunner => {
    return async (madeCall: ProviderToolCall): Promise<string> => {
      const assessment = await assessCall(deps, madeCall);
      if ("refusal" in assessment) {
        const { toolCall, reason, answer } = assessment.refusal;
        onDecision?.({ toolCall, decision: "deny", reason });
        return answer;
      }
      const a = assessment.assessed;
      const { toolCall, evaluation, workspaceRoot, hostContext } = a;
      let widened = false;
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
        widened = answer.widened === true;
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
      const run = admittedRunner(engine, toolCall, a.risk, workspaceRoot, evaluation, next);
      const sent = widened ? withoutEscalate(madeCall) : a.downgraded;
      const judged = sent ?? madeCall;
      const ran = runPastThePlane(judged, toolCall, hostContext, run, a.owedAsk, workspaceRoot);
      if (!sent) return await ran;
      sessionGrants.noteSandboxRun(madeCall.id);
      return widenedRunNote(await ran, sessionGrants);
    };
  };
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

/** Moves the turn to awaiting_permission while a dialog is open, and back when it closes. */
function suspensionLifecycle(
  toolCall: ProviderToolCall,
  onSuspension: ((event: { toolCall: ProviderToolCall; suspended: boolean }) => void) | undefined
): { suspend(): void; resume(): void } {
  let suspended = false;
  return {
    suspend: () => {
      if (suspended) return;
      suspended = true;
      onSuspension?.({ toolCall, suspended: true });
    },
    resume: () => {
      if (!suspended) return;
      suspended = false;
      onSuspension?.({ toolCall, suspended: false });
    }
  };
}

type PermissionDecisionSink = (event: {
  toolCall: ProviderToolCall;
  decision: "ask" | "allow" | "deny";
  reason: string;
}) => void;

/**
 * The ask path: preflight, then the dialog. Returns the rejection text the
 * model sees, or undefined when the call may run.
 */
/**
 * The sandbox widening an escalate ask offered. A plain yes takes it: it opens
 * only what an earlier denial named and keeps the sandbox on, which is narrower
 * than leaving the sandbox, and the user answers once per project instead of
 * per command.
 */
function offeredWidening(offer: PermissionRememberRule | undefined): string | undefined {
  return offer && parseWideningRule(offer.rule) ? offer.rule : undefined;
}

async function askUserBeforeRun(input: {
  a: AssessedCall;
  deps: AssessmentDeps;
  controller: PermissionController;
  plan: BatchAskPlan | undefined;
  onDecision: PermissionDecisionSink | undefined;
  onSuspension: ((event: { toolCall: ProviderToolCall; suspended: boolean }) => void) | undefined;
  onRememberPath:
    ((event: { pathPrefix: string; tool: string; access: "read" | "write" }) => void) | undefined;
  onRememberRule: ((event: { rule: string; tool: string }) => void) | undefined;
}): Promise<{ rejection?: string; widened?: boolean }> {
  const { a, deps, controller, plan, onDecision, onSuspension, onRememberPath, onRememberRule } =
    input;
  const { toolCall, boundary, owedAsk, subjectAccess } = a;
  const { sessionGrants } = deps;
  const toolName = toolCall.function.name;
  const prepared = prepareAsk(deps, a);
  const { reasonPhrase, reason, rememberablePathPrefix, forcedDialog, preflight } = prepared;
  let widened = false;
  if (preflight.kind === "allow") {
    onDecision?.({ toolCall, decision: "allow", reason: "permission-preflight-allow" });
  } else if (preflight.kind === "deny") {
    onDecision?.({ toolCall, decision: "deny", reason: preflight.resolution.code });
    return { rejection: formatPermissionRejection(preflight.resolution.code) };
  } else {
    onDecision?.({ toolCall, decision: "ask", reason });
    const requestedBy = currentSubAgentWorker();
    const lifecycle = suspensionLifecycle(toolCall, onSuspension);
    const ask = (group?: readonly ModeAskMember[]) => {
      const grouped = group && groupedAsk(preflight.prompt, group);
      return controller.ask(toolCall, reason, lifecycle, {
        ...(rememberablePathPrefix ? { rememberablePathPrefix } : {}),
        ...(requestedBy ? { requestedBy } : {}),
        ...(forcedDialog ? { forceDialog: true } : {}),
        ...(reasonPhrase ? { reasonPhrase } : {}),
        ...(group ? { modeOnly: true } : {}),
        ...(grouped?.batch ? { batch: grouped.batch } : {}),
        prompt: grouped?.prompt ?? preflight.prompt
      });
    };
    const subject = modeOnlySubject(a, prepared);
    let decision: PermissionResolution;
    try {
      decision = normalizePermissionResolution(
        await (subject
          ? askModeBatch({
              plan,
              leader: { call: toolCall, subject },
              park: async (members) => normalizePermissionResolution(await ask(members))
            })
          : ask())
      );
    } finally {
      lifecycle.resume();
    }
    if (!decision.allowed) {
      onDecision?.({ toolCall, decision: "deny", reason: decision.code });
      // A declining dialog must not tell the model less than the
      // channel-less path would: the boundary verdict names the rejection
      // (`declinedMessage`: the user WAS asked), and a preflight code (e.g.
      // workspace_file_access) outranks it.
      if (preflight.kind === "ask" && preflight.denyCode) {
        return { rejection: formatPermissionRejection(preflight.denyCode) };
      }
      if (boundary?.decision === "ask" && boundary.declined) {
        return { rejection: renderBlockedRefusal(boundary.declined) };
      }
      if (owedAsk?.declinedMessage && decision.code === "user_denied") {
        return { rejection: owedAsk.declinedMessage };
      }
      return { rejection: formatPermissionRejection(decision.code) };
    }
    if (decision.rememberPathPrefix) {
      onRememberPath?.({
        pathPrefix: decision.rememberPathPrefix,
        tool: toolName,
        access: subjectAccess
      });
    }
    const rememberRule = decision.rememberRule ?? offeredWidening(preflight.prompt.rememberRule);
    if (rememberRule && !sessionGrants.remember(rememberRule)) {
      onRememberRule?.({ rule: rememberRule, tool: toolName });
    }
    widened = !!rememberRule && parseWideningRule(rememberRule) !== undefined;
    for (const rule of preflight.prompt.chatSiteRules ?? []) sessionGrants.browserSites.add(rule);
    onDecision?.({ toolCall, decision: "allow", reason: "user-approved" });
  }
  return { widened };
}

/**
 * A settings allow rule (`Bash(npm test:*)`) skips the dialog for that command,
 * but never for a destructive / secret / escalating one. Returns the rejection
 * text, or undefined when the call may run.
 */
async function gateSettingsAllowedShell(input: {
  toolCall: ProviderToolCall;
  evaluation: PolicyEvaluation;
  workspaceRoot: string | undefined;
  hostContext: PermissionAskHostContext | undefined;
  sessionGrants: SessionShellGrants;
  controller: PermissionController;
  onDecision: PermissionDecisionSink | undefined;
  onSuspension: ((event: { toolCall: ProviderToolCall; suspended: boolean }) => void) | undefined;
}): Promise<string | undefined> {
  const { toolCall, evaluation, workspaceRoot, hostContext, controller, onDecision } = input;
  const verdict = resolvePermissionAskPreflight({
    toolName: toolCall.function.name,
    toolArgumentsJson: toolCall.function.arguments,
    askReason: evaluation.reason,
    workspaceRoot: workspaceRoot ?? "",
    osSandboxActive: hostContext?.osSandboxActive === true,
    ...(hostContext?.shellReach ? { shellReach: hostContext.shellReach } : {}),
    shellAutoApprove: true,
    allowedCommands: [],
    sessionEscalationPrefixes: input.sessionGrants.prefixes(),
    credentialWidened: input.sessionGrants.granted().credentialFiles.length > 0
  });
  if (verdict.kind === "deny") {
    onDecision?.({ toolCall, decision: "deny", reason: verdict.resolution.code });
    return formatPermissionRejection(verdict.resolution.code);
  }
  if (verdict.kind === "ask") {
    onDecision?.({ toolCall, decision: "ask", reason: evaluation.reason });
    const requestedBy = currentSubAgentWorker();
    const lifecycle = suspensionLifecycle(toolCall, input.onSuspension);
    let decision: PermissionResolution;
    try {
      decision = normalizePermissionResolution(
        await controller.ask(
          toolCall,
          verdict.prompt.displayReason || evaluation.reason,
          lifecycle,
          {
            ...(requestedBy ? { requestedBy } : {}),
            reasonPhrase: verdict.prompt.displayReasonPhrase,
            prompt: verdict.prompt
          }
        )
      );
    } finally {
      lifecycle.resume();
    }
    if (!decision.allowed) {
      onDecision?.({ toolCall, decision: "deny", reason: decision.code });
      return formatPermissionRejection(decision.code);
    }
  }
  onDecision?.({ toolCall, decision: "allow", reason: evaluation.reason });
  return undefined;
}
