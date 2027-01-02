// The two ways a judged call reaches the user: the ask path, and the dialog a
// settings allow rule cannot skip.
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  type PermissionAskHostContext,
  resolvePermissionAskPreflight
} from "./permission-ask-policy.js";
import { isPushRule, parseWideningRule } from "../../permissions/session-shell-rules.js";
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
  deniedByUser,
  formatPermissionRejection,
  type PermissionRejectCode,
  type PermissionResolution,
  normalizePermissionResolution
} from "../../permissions/permission-resolution.js";
import { askDiff } from "./permission-ask-diff.js";
import { hasChangePreview } from "../../tools/definitions/handlers/write-change-preview.js";
import { currentSubAgentWorker } from "../../tools/shell/shell-task-owner.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import type { PolicyEvaluation } from "../../permissions/policy-engine.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import type { SandboxWidening, SandboxWideningStore } from "../../sandbox/types.js";
import { commandIsAllowlisted, refusedNetworkRefusal } from "./permission-network-offer.js";
import { withOpenedReads } from "./permission-command-reads.js";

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

/** What an approved escalate ask opened inside the sandbox, instead of leaving it. */
export interface OpenedSandbox {
  /** Set for a plain yes: the store the approved call alone runs under. */
  once?: { store: SandboxWideningStore; label: string };
}

/** The rejection the model reads after the dialog ended without a yes. */
function declinedRejection(
  code: Extract<PermissionResolution, { allowed: false }>["code"],
  preflight: ReturnType<typeof prepareAsk>["preflight"],
  boundary: AssessedCall["boundary"],
  owedAsk: AssessedCall["owedAsk"]
): string {
  // A no of the user is led by its own marker whatever the ask was about: the clients show a
  // decision by it, not a call that failed.
  const said = (text: string) => (code === "user_denied" ? deniedByUser(text) : text);
  // A declining dialog must not tell the model less than the channel-less path would: the boundary
  // verdict names the rejection, and a preflight code (e.g. workspace_file_access) outranks it.
  if (preflight.kind === "ask" && preflight.denyCode) {
    return said(formatPermissionRejection(preflight.denyCode));
  }
  if (boundary?.decision === "ask" && boundary.declined) {
    return said(renderBlockedRefusal(boundary.declined));
  }
  if (owedAsk?.declinedMessage && code === "user_denied") {
    return owedAsk.declinedMessage;
  }
  const widening =
    preflight.kind === "ask"
      ? parseWideningRule(preflight.prompt.rememberRule?.rule ?? "")
      : undefined;
  if (widening?.hosts.length && code === "user_denied") {
    return said(renderBlockedRefusal(refusedNetworkRefusal(widening.hosts)));
  }
  return formatPermissionRejection(code);
}

/**
 * Keeps what an approving answer asked to remember. An ask that offered a
 * widening keeps the sandbox on for either yes: the remembered one opens it for
 * the project, a plain one for this call. A command the answer put on the
 * allowed list keeps the widening too: without it the command would be stopped
 * and asked about again.
 */
function rememberApprovedAnswer(
  decision: Extract<PermissionResolution, { allowed: true }>,
  prompt: PermissionAskPrompt,
  remember: {
    tool: string;
    access: "read" | "write";
    sessionGrants: SessionShellGrants;
    pullRequestPush: PermissionAskHostContext["pullRequestPush"];
    /** The command is on the allowed list now: the client added it with this answer. */
    commandAllowed: () => boolean;
    onRememberPath:
      ((event: { pathPrefix: string; tool: string; access: "read" | "write" }) => void) | undefined;
    onRememberRule: ((event: { rule: string; tool: string }) => void) | undefined;
  }
): OpenedSandbox | undefined {
  const { tool, access, sessionGrants, onRememberPath, onRememberRule } = remember;
  if (decision.rememberPathPrefix) {
    onRememberPath?.({
      pathPrefix: decision.rememberPathPrefix,
      tool,
      access
    });
  }
  const { rememberRule } = decision;
  if (rememberRule && isPushRule(rememberRule)) remember.pullRequestPush?.allow();
  else if (rememberRule && !sessionGrants.remember(rememberRule)) {
    onRememberRule?.({ rule: rememberRule, tool });
  }
  for (const rule of prompt.chatSiteRules ?? []) sessionGrants.browserSites.add(rule);
  if (rememberRule) return parseWideningRule(rememberRule) ? {} : undefined;
  const offer = prompt.rememberRule;
  const widening = offer && parseWideningRule(offer.rule);
  if (!widening) return undefined;
  if (prompt.suggestedPrefixes.length > 0 && remember.commandAllowed()) {
    sessionGrants.remember(offer.rule);
    return {};
  }
  return { once: { store: sessionGrants.forOneRun(widening), label: offer.label } };
}

/** What a yes to this question opens in the sandbox; the store then lets the answer open it. */
function offeredWidening(
  grants: SessionShellGrants,
  prompt: PermissionAskPrompt
): SandboxWidening | undefined {
  const widening = parseWideningRule(prompt.rememberRule?.rule ?? "");
  if (widening) grants.noteOffered(widening.hosts);
  return widening;
}

/** Codes of a question that ended without an answer. */
const UNANSWERED: ReadonlySet<PermissionRejectCode> = new Set(["cancelled", "superseded"]);

/**
 * A no refuses the hosts for the chat's web tools too, until a yes. A run with nobody to ask
 * answers no as well; a stopped question answers nothing.
 */
function noteWideningAnswer(
  grants: SessionShellGrants,
  widening: SandboxWidening,
  decision: PermissionResolution,
  line: string
): void {
  grants.noteAnswered(widening, decision.allowed ? line : undefined);
  if (decision.allowed) grants.liftRefusal(widening.hosts);
  else if (!UNANSWERED.has(decision.code)) grants.noteRefused(widening.hosts);
}

/** The answer to an outside read holds for the place, so the chat's commands follow it. */
function noteReadAnswer(
  grants: SessionShellGrants,
  readPaths: readonly string[] | undefined,
  decision: PermissionResolution
): void {
  if (!readPaths) return;
  if (decision.allowed) grants.refusedReads.allow(readPaths);
  else if (!UNANSWERED.has(decision.code)) grants.refusedReads.refuse(readPaths);
}

/** The folder the dialog offers to remember, and that the call only reads there. */
function outsidePathOptions(
  rememberablePathPrefix: string | undefined,
  access: AssessedCall["subjectAccess"]
) {
  if (!rememberablePathPrefix) return {};
  return {
    rememberablePathPrefix,
    ...(access === "read" ? { readsOutside: true as const } : {})
  };
}

/** Whether the allowed list, read after the answer, covers the asked command. */
function commandAllowedNow(deps: AssessmentDeps, a: AssessedCall): boolean {
  return commandIsAllowlisted(a.toolCall, deps.getPermissionAskContext?.(), a.workspaceRoot ?? "");
}

/** The change the dialog shows; a flagged call shows no content. */
function shownDiff(
  prompt: PermissionAskPrompt,
  calls: ProviderToolCall[],
  deps: AssessmentDeps,
  workspaceRoot: string | undefined
): ReturnType<typeof askDiff> | undefined {
  const name = calls[0]?.function.name ?? "";
  return !prompt.safetyWarning && hasChangePreview(name)
    ? askDiff(calls, deps, workspaceRoot)
    : undefined;
}

/** The answer to a call that wants a network the user refused since they last wrote. */
function refusedAgain(
  sessionGrants: AssessmentDeps["sessionGrants"],
  widening: ReturnType<typeof offeredWidening>
): string | undefined {
  const hosts = sessionGrants.justRefusedHosts(widening?.hosts ?? []);
  return hosts.length > 0 ? renderBlockedRefusal(refusedNetworkRefusal(hosts)) : undefined;
}

/** Shows the dialog for one call, or for `group` as one question. */
async function showAsk(
  input: {
    a: AssessedCall;
    deps: AssessmentDeps;
    controller: PermissionController;
    prepared: ReturnType<typeof prepareAsk>;
    prompt: PermissionAskPrompt;
    lifecycle: ReturnType<typeof suspensionLifecycle>;
  },
  group: readonly ModeAskMember[] | undefined
): ReturnType<PermissionController["ask"]> {
  const { a, deps, prompt } = input;
  const { reasonPhrase, reason, rememberablePathPrefix, forcedDialog } = input.prepared;
  const requestedBy = currentSubAgentWorker();
  const grouped = group && groupedAsk(prompt, group);
  const calls = grouped?.batch && group ? group.map((member) => member.call) : [a.toolCall];
  // Awaited only where there is one: other tools keep the ask synchronous.
  const shown = shownDiff(prompt, calls, deps, a.workspaceRoot);
  const diff = shown && (await shown);
  return input.controller.ask(a.toolCall, reason, input.lifecycle, {
    ...outsidePathOptions(rememberablePathPrefix, a.subjectAccess),
    ...(requestedBy ? { requestedBy } : {}),
    ...(forcedDialog ? { forceDialog: true } : {}),
    ...(reasonPhrase ? { reasonPhrase } : {}),
    ...(group ? { modeOnly: true } : {}),
    ...(grouped?.batch ? { batch: grouped.batch } : {}),
    ...(diff ? { diff } : {}),
    prompt: grouped?.prompt ?? prompt
  });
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
}): Promise<{ rejection?: string; opened?: OpenedSandbox | undefined }> {
  const { a, deps, controller, plan, onDecision, onSuspension, onRememberPath, onRememberRule } =
    input;
  const { toolCall, boundary, owedAsk, subjectAccess } = a;
  const { sessionGrants } = deps;
  const prepared = prepareAsk(deps, a);
  const { reason, preflight } = prepared;
  let opened: OpenedSandbox | undefined;
  if (preflight.kind === "allow") {
    noteReadAnswer(sessionGrants, boundary?.readPaths, { allowed: true });
    onDecision?.({ toolCall, decision: "allow", reason: "permission-preflight-allow" });
  } else if (preflight.kind === "deny") {
    onDecision?.({ toolCall, decision: "deny", reason: preflight.resolution.code });
    return { rejection: formatPermissionRejection(preflight.resolution.code) };
  } else {
    const widening = offeredWidening(sessionGrants, preflight.prompt);
    const refused = refusedAgain(sessionGrants, widening);
    if (refused) {
      onDecision?.({ toolCall, decision: "deny", reason: "refused_network" });
      return { rejection: refused };
    }
    onDecision?.({ toolCall, decision: "ask", reason });
    const lifecycle = suspensionLifecycle(toolCall, onSuspension);
    const ask = (group?: readonly ModeAskMember[]) =>
      showAsk({ a, deps, controller, prepared, prompt: preflight.prompt, lifecycle }, group);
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
    if (widening) noteWideningAnswer(sessionGrants, widening, decision, preflight.prompt.command);
    // A no to a host is about the host.
    if (!widening) sessionGrants.refusedCommands.noteAnswer(preflight.prompt.command, decision);
    noteReadAnswer(sessionGrants, boundary?.readPaths, decision);
    if (!decision.allowed) {
      onDecision?.({ toolCall, decision: "deny", reason: decision.code });
      return { rejection: declinedRejection(decision.code, preflight, boundary, owedAsk) };
    }
    opened = rememberApprovedAnswer(decision, preflight.prompt, {
      tool: toolCall.function.name,
      access: subjectAccess,
      sessionGrants,
      pullRequestPush: a.hostContext?.pullRequestPush,
      commandAllowed: () => commandAllowedNow(deps, a),
      onRememberPath,
      onRememberRule
    });
    onDecision?.({ toolCall, decision: "allow", reason: "user-approved" });
  }
  return { opened: withOpenedReads(opened, boundary, sessionGrants) };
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
