// The two ways a judged call reaches the user: the ask path, and the dialog a
// settings allow rule cannot skip.
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  type PermissionRememberRule,
  type PermissionAskHostContext,
  resolvePermissionAskPreflight
} from "./permission-ask-policy.js";
import { parseWideningRule } from "../../permissions/session-shell-rules.js";
import {
  type AssessedCall,
  type AssessmentDeps,
  prepareAsk
} from "./permission-call-assessment.js";
import type { PermissionAskPrompt, PermissionController } from "./permission-ask-types.js";
import {
  type BatchAskPlan,
  type ModeAskMember,
  groupedAsk,
  modeOnlySubject,
  askModeBatch
} from "./permission-batch-ask.js";
import {
  formatPermissionRejection,
  type PermissionResolution,
  normalizePermissionResolution
} from "../../permissions/permission-resolution.js";
import { askDiff } from "./permission-ask-diff.js";
import { hasChangePreview } from "../../tools/definitions/handlers/write-change-preview.js";
import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import type { PolicyEvaluation } from "../../permissions/policy-engine.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";

/** Moves the turn to awaiting_permission while a dialog is open, and back when it closes. */
export function suspensionLifecycle(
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

export type PermissionDecisionSink = (event: {
  toolCall: ProviderToolCall;
  decision: "ask" | "allow" | "deny";
  reason: string;
}) => void;

/**
 * The sandbox widening an escalate ask offered. A plain yes takes it: it opens
 * only what an earlier denial named and keeps the sandbox on, which is narrower
 * than leaving the sandbox, and the user answers once per project instead of
 * per command.
 */
function offeredWidening(offer: PermissionRememberRule | undefined): string | undefined {
  return offer && parseWideningRule(offer.rule) ? offer.rule : undefined;
}

/** The rejection the model reads after the user declined the dialog. */
function declinedRejection(
  code: Extract<PermissionResolution, { allowed: false }>["code"],
  preflight: ReturnType<typeof prepareAsk>["preflight"],
  boundary: AssessedCall["boundary"],
  owedAsk: AssessedCall["owedAsk"]
): string {
  // A declining dialog must not tell the model less than the
  // channel-less path would: the boundary verdict names the rejection
  // (`declinedMessage`: the user WAS asked), and a preflight code (e.g.
  // workspace_file_access) outranks it.
  if (preflight.kind === "ask" && preflight.denyCode) {
    return formatPermissionRejection(preflight.denyCode);
  }
  if (boundary?.decision === "ask" && boundary.declined) {
    return renderBlockedRefusal(boundary.declined);
  }
  if (owedAsk?.declinedMessage && code === "user_denied") {
    return owedAsk.declinedMessage;
  }
  return formatPermissionRejection(code);
}

/** Keeps what an approving answer asked to remember; true when it widens this run's sandbox. */
function rememberApprovedAnswer(
  decision: Extract<PermissionResolution, { allowed: true }>,
  prompt: PermissionAskPrompt,
  remember: {
    tool: string;
    access: "read" | "write";
    sessionGrants: SessionShellGrants;
    onRememberPath:
      ((event: { pathPrefix: string; tool: string; access: "read" | "write" }) => void) | undefined;
    onRememberRule: ((event: { rule: string; tool: string }) => void) | undefined;
  }
): boolean {
  const { tool, access, sessionGrants, onRememberPath, onRememberRule } = remember;
  if (decision.rememberPathPrefix) {
    onRememberPath?.({
      pathPrefix: decision.rememberPathPrefix,
      tool,
      access
    });
  }
  const rememberRule = decision.rememberRule ?? offeredWidening(prompt.rememberRule);
  if (rememberRule && !sessionGrants.remember(rememberRule)) {
    onRememberRule?.({ rule: rememberRule, tool });
  }
  const widened = !!rememberRule && parseWideningRule(rememberRule) !== undefined;
  for (const rule of prompt.chatSiteRules ?? []) sessionGrants.browserSites.add(rule);
  return widened;
}

/**
 * The ask path: preflight, then the dialog. Returns the rejection text the
 * model sees, or undefined when the call may run.
 */
export async function askUserBeforeRun(input: {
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
    const ask = async (group?: readonly ModeAskMember[]) => {
      const grouped = group && groupedAsk(preflight.prompt, group);
      const calls = grouped?.batch && group ? group.map((member) => member.call) : [toolCall];
      // A flagged call shows no content; other tools keep the ask synchronous.
      const diff =
        !preflight.prompt.safetyWarning && hasChangePreview(toolName)
          ? await askDiff(calls, deps, a.workspaceRoot)
          : undefined;
      return controller.ask(toolCall, reason, lifecycle, {
        ...(rememberablePathPrefix ? { rememberablePathPrefix } : {}),
        ...(rememberablePathPrefix && subjectAccess === "read"
          ? { readsOutside: true as const }
          : {}),
        ...(requestedBy ? { requestedBy } : {}),
        ...(forcedDialog ? { forceDialog: true } : {}),
        ...(reasonPhrase ? { reasonPhrase } : {}),
        ...(group ? { modeOnly: true } : {}),
        ...(grouped?.batch ? { batch: grouped.batch } : {}),
        ...(diff ? { diff } : {}),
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
      return { rejection: declinedRejection(decision.code, preflight, boundary, owedAsk) };
    }
    widened = rememberApprovedAnswer(decision, preflight.prompt, {
      tool: toolName,
      access: subjectAccess,
      sessionGrants,
      onRememberPath,
      onRememberRule
    });
    onDecision?.({ toolCall, decision: "allow", reason: "user-approved" });
  }
  return { widened };
}

/**
 * A settings allow rule (`Bash(npm test:*)`) skips the dialog for that command,
 * but never for a destructive / secret / escalating one. Returns the rejection
 * text, or undefined when the call may run.
 */
export async function gateSettingsAllowedShell(input: {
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
