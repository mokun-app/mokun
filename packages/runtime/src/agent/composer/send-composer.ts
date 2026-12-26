/**
 * `AgentController.sendComposer` glue, extracted so the controller method
 * becomes a thin delegate. Handles input parsing / slash commands / resume
 * attachment recovery / hooks, then hands off to the chat-plan, prompt, and
 * orchestrator stages before the shared try/catch/finally.
 */

import type { ImageAttachment } from "../../image/types.js";
import type { AgentState } from "../store/agent-store.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { buildComposerCommandContext, resolveComposerControlAction } from "../commands.js";
import { handleSlashCommand } from "../slash-handlers.js";
import { toStoreDocumentAttachment } from "./composer-resume.js";
import { ensureTodoObligationEpoch } from "../presentation/todo-obligation-scope.js";
import { buildAttachmentEvidenceDirective } from "../attachment-evidence-directive.js";
import { prepareTurnAttachments, turnAttachmentFacts } from "./send-composer-attachments.js";
import { buildSkillTurnDirectives } from "../../skills/skill-turn-directives.js";
import { AnchorStateManager } from "../../workspace/anchor-state-manager.js";
import {
  formatProviderError,
  normalizeProviderError,
  providerErrorNoticePhrase
} from "../../provider/provider-errors.js";
import { failureNoticeExtras } from "../../provider/provider-failure-remedy.js";
import { prepareSubmitTools } from "./send-composer-tool-setup.js";
import { prepareSkillHooksWhileGenerating } from "./send-composer-skill-command.js";
import { formatHookList, formatHooksNotRun } from "../hooks/project-hooks.js";
import { buildTurnPromptContext } from "./send-composer-prompt.js";
import { runOrchestratorTurn } from "./send-composer-orchestrator.js";
import { holdUnsentSubmit, keepUnsentSubmits } from "./send-composer-unsent.js";
import { slashCommandHostOf, submitUntrustedFields } from "./send-composer-seed.js";
import { awaitSubmitReadiness } from "../submit-readiness.js";
import { hostKeyReadinessGate } from "../../provider/host-key-handoff.js";
import type { SendComposerHost } from "./send-composer-host.js";
import {
  composeSubmitText,
  pinGoal,
  resolveSubmitCommand,
  type SendComposerOptions,
  type SubmitCommand,
  type SubmitText
} from "./send-composer-submit-text.js";

export type { SendComposerOptions } from "./send-composer-submit-text.js";

/** The user's UserPromptSubmit hook: its notices and context for the turn, or `blocked`. */
async function runPromptSubmitHook(
  host: SendComposerHost,
  modelText: string
): Promise<{ blocked: boolean; messages: ProviderMessage[] }> {
  const messages: ProviderMessage[] = [];
  if (!host.deps.hookRunner) return { blocked: false, messages };
  const promptHook = await host.deps.hookRunner.run("UserPromptSubmit", {
    cwd: host.deps.workspaceRoot,
    prompt: modelText
  });
  // A hook that could not run at all is never silent (its check did not happen).
  const notRun = formatHooksNotRun(promptHook.notRun);
  if (notRun) {
    host.store.applyNotice("hook_not_run", { hooks: formatHookList(promptHook.notRun ?? []) });
    messages.push({ role: "system", content: notRun });
  }
  if (promptHook.blocked) {
    host.store.applyNotice(
      "hook_blocked_prompt",
      promptHook.reason !== undefined ? { reason: promptHook.reason } : {}
    );
    return { blocked: true, messages };
  }
  if (promptHook.additionalContext) {
    messages.push({
      role: "system",
      content: `[PROJECT HOOK CONTEXT]\n${promptHook.additionalContext}`
    });
  }
  return { blocked: false, messages };
}

/**
 * Activate the invoked skill: the prose after `/command` is the invocation's
 * `$ARGUMENTS`; its binding is committed to history by the run entry, never
 * written into the skill body. Same activation seam as `load_skill`:
 * ask about the skill's hooks before its section (and hooks notice) is
 * rendered into this turn's prompt — with the submit already generating, so a
 * send during the question queues.
 */
async function activateInvokedSkill(
  host: SendComposerHost,
  command: SubmitCommand,
  trimmed: string
): Promise<string | undefined> {
  const { commandHint, commandInput } = command;
  host.deps.skillService?.prepareForPrompt?.({
    maxPromptTokens: host.deps.getMaxPromptTokens?.()
  });
  const skillArgumentBinding =
    commandHint?.source !== "skill"
      ? undefined
      : commandHint.skillId
        ? host.deps.skillService?.activateForCommand?.(commandHint.skillId, commandInput)
        : host.deps.skillService?.activateSlash?.(trimmed).argumentBinding;
  const hookRunner = host.deps.hookRunner;
  if (commandHint?.source === "skill" && hookRunner) {
    await prepareSkillHooksWhileGenerating(host.store, () => hookRunner.prepareSkillHooks());
  }
  return skillArgumentBinding;
}

type SubmitOptionsSettled = SubmitText["submitOptions"];

/**
 * The submit is admitted: the epoch advances, a checkpoint run opens, the todo
 * obligation continues or opens anew, and the user's row (or the resume
 * notice) shows. Returns the submit's epoch and the id of its row.
 */
function admitSubmit(
  host: SendComposerHost,
  admission: {
    currentState: AgentState;
    isResume: boolean;
    submittedText: string;
    transcriptText: string;
    userImageAttachments: ImageAttachment[];
    documentSummaries: ReturnType<typeof toStoreDocumentAttachment>[];
    submitOptions: SubmitOptionsSettled;
  }
): { epoch: number; userRowId: string | undefined } {
  const { currentState, isResume, userImageAttachments, documentSummaries } = admission;
  host.store.setState((prev) => ({
    ...prev,
    isPaused: false,
    generating: true,
    lastRunOutcome: undefined
  }));
  host.store.setLoading(true);

  const epoch = host.incrementEpoch();

  // New checkpoint run per user submit — every file the agent touches in
  // this run gets its pre-image snapshotted. The runId is attached to the
  // user message so the GUI can offer per-message "Restore checkpoint".
  host.deps.codeRepairSession?.reset();
  AnchorStateManager.reset(currentState.sessionId);
  const checkpointRunId = host.deps.checkpointManager?.beginRun(admission.submittedText);

  // Todo obligations continue while open work exists; a submit after the list
  // is done opens a new epoch (structural — the wording is never read).
  const obligation = ensureTodoObligationEpoch({
    activeEpochId: host.store.getState().activeTodoObligationEpochId,
    todos: host.store.getState().todos,
    keepEpoch: isResume
  });
  host.store.applyTodoObligationEpoch(obligation.activeEpochId, obligation.todos);

  if (!isResume) {
    host.getCurrentOrchestrator()?.cancel();
    host.store.applyUserMessage(
      admission.transcriptText,
      userImageAttachments.length > 0 ? userImageAttachments.map((a) => a.originalPath) : undefined,
      documentSummaries.length > 0 ? documentSummaries : undefined,
      checkpointRunId,
      admission.submitOptions
    );
    return { epoch, userRowId: host.store.getState().messages.at(-1)?.id };
  }
  host.store.applyNotice("resuming", {}, "control");
  return { epoch, userRowId: undefined };
}

/** What the model turn of one admitted submit runs on. */
interface SubmitTurnArgs {
  submittedAtMs: number;
  currentState: AgentState;
  isResume: boolean;
  modelText: string;
  turnAttachments: Awaited<ReturnType<typeof prepareTurnAttachments>>;
  commandContext: string | undefined;
  skillArgumentBinding: string | undefined;
  skillBodies: string[];
  hookContextMessages: ProviderMessage[];
  skillTurnDirectives: string | null;
  skillActive: boolean;
  chatMcpServersOverride: string[] | undefined;
  submitOptions: SubmitOptionsSettled;
  goalPinned: boolean;
  epoch: number;
  userRowId: string | undefined;
}

/** Durable paths of this turn's attachments — registered as untrusted sources. */
function attachmentSourcePathsOf(
  attachments: Pick<SubmitTurnArgs["turnAttachments"], "userImageAttachments" | "documents">
): string[] {
  return [
    ...attachments.userImageAttachments.map((image) => image.originalPath),
    ...attachments.documents.flatMap((doc) => (doc.originalPath ? [doc.originalPath] : []))
  ];
}

/** Tools, prompt and the orchestrator turn of an admitted submit. */
async function runSubmitTurn(host: SendComposerHost, args: SubmitTurnArgs): Promise<void> {
  const { turnAttachments, modelText, currentState } = args;
  const toolSetup = await prepareSubmitTools(host, {
    modelText,
    skillActive: args.skillActive,
    ...(args.chatMcpServersOverride ? { chatMcpServersOverride: args.chatMcpServersOverride } : {})
  });

  const promptContext = await buildTurnPromptContext(host, {
    currentState,
    modelText,
    routerTools: toolSetup.routerTools
  });

  // The manifest names only tools this turn actually offers.
  const attachmentEvidenceDirective = buildAttachmentEvidenceDirective(
    turnAttachments.evidenceTargets,
    {
      offeredTools: new Set(toolSetup.routerTools.map((tool) => tool.name)),
      failures: turnAttachments.failures
    }
  );

  await runOrchestratorTurn(host, {
    submittedAtMs: args.submittedAtMs,
    currentState,
    isResume: args.isResume,
    modelText,
    imageAttachments: turnAttachments.imageAttachments,
    routerTools: toolSetup.routerTools,
    subAgentTools: toolSetup.subAgentTools,
    systemPrompt: promptContext.systemPrompt,
    toolContextReminder: promptContext.toolContextReminder,
    promptChanged: promptContext.promptChanged,
    isChatSurface: promptContext.isChatSurface,
    ...promptContext.thinking,
    maxTurns: promptContext.maxTurns,
    commandContext: args.commandContext,
    skillArgumentBinding: args.skillArgumentBinding,
    skillBodies: args.skillBodies,
    hookContextMessages: args.hookContextMessages,
    documentContext: turnAttachments.documentContext,
    skillTurnDirectives: args.skillTurnDirectives,
    attachmentEvidenceDirective,
    ...turnAttachmentFacts(turnAttachments),
    ...submitUntrustedFields(args.submitOptions, modelText),
    attachmentSourcePaths: attachmentSourcePathsOf(turnAttachments),
    epoch: args.epoch,
    userRowId: args.userRowId,
    ...(args.goalPinned ? { goal: true } : {})
  });
}

/** A failed submit: the provider reason on the streaming rows, the turn and the transcript. */
function reportSubmitFailure(host: SendComposerHost, error: unknown): void {
  const message = formatProviderError(error);
  const notice = message.replace(/^Error:\s*/i, "");
  // Fail streaming tool rows with the provider reason before freezing the
  // turn presentation (otherwise they finalize as "completed").
  host.getEventBridge()?.failInFlightToolsForProviderError(error);
  host.getEventBridge()?.finalizeUserTurnPresentation();
  const errorKind = normalizeProviderError(error).kind;
  const noticePhrase = providerErrorNoticePhrase(error);
  host.store.setGenerationOutcome("failed", notice, errorKind, noticePhrase);
  // Persist into the transcript so session dumps show the failure — the
  // ephemeral generationNotice alone vanishes on reload / sync. The kind
  // persists too: clients classify the failure by code after a reload.
  host.store.applyNotice("run_failed", {
    errorKind,
    detail: notice,
    ...failureNoticeExtras(errorKind, noticePhrase)
  });
}

/** Everything a submit settles before the turn is admitted: the command, the model text and the prompt hook's messages. */
interface PreparedSubmit {
  command: ReturnType<typeof resolveSubmitCommand>;
  currentState: ReturnType<SendComposerHost["store"]["getState"]>;
  trimmed: string;
  text: NonNullable<Awaited<ReturnType<typeof composeSubmitText>>>;
  hookContextMessages: NonNullable<Awaited<ReturnType<typeof runPromptSubmitHook>>>["messages"];
}

/** `undefined` when the submit ends here: a control command, an empty input, or a blocking hook. */
async function prepareSubmit(
  host: SendComposerHost,
  input: string,
  options: SendComposerOptions
): Promise<PreparedSubmit | undefined> {
  const {
    isResume = false,
    imageAttachments = [],
    documentAttachments = [],
    attachmentFailures = []
  } = options;
  const { goal, trimmed } = pinGoal(input, options.goal);

  // Harness controls (`/clear`, `/compact`) run outside the model turn — never
  // as COMPOSER COMMAND intent injection.
  if (!isResume) {
    const control = resolveComposerControlAction(trimmed, options.commandHint);
    if (control) {
      await handleSlashCommand({ type: control }, host.deps, host.store, slashCommandHostOf(host));
      return undefined;
    }
  }

  const command = resolveSubmitCommand(host, trimmed, goal, options.commandHint, isResume);
  const currentState = host.store.getState();
  const hasAttachments =
    imageAttachments.length > 0 || documentAttachments.length > 0 || attachmentFailures.length > 0;
  if (!trimmed && !command.goalPinned && !isResume && !hasAttachments) return undefined;

  const text = await composeSubmitText(host, input, options, command, {
    currentState,
    hasAttachments,
    trimmed
  });
  if (!text) return undefined;

  const hook = !isResume ? await runPromptSubmitHook(host, text.modelText) : null;
  if (hook?.blocked) return undefined;
  return { command, currentState, trimmed, text, hookContextMessages: hook?.messages ?? [] };
}

/** Failed / cancelled submits drop their slot hold without saving; only a run that settled on its own sends the next queued item. */
async function settleSubmit(
  host: SendComposerHost,
  epoch: number,
  releaseIds: readonly string[]
): Promise<void> {
  host.releaseKvSlot();
  if (releaseIds.length > 0) await host.deps.attachments?.releaseRun(releaseIds);
  // A Stop (cancel bumps the epoch) leaves the queue as it is — the user stopped
  // the agent, so nothing queued may start by itself.
  if (epoch === host.getEpoch() && !host.store.getState().generating) {
    void host.flushComposerQueue();
  }
}

export async function sendComposerImpl(
  host: SendComposerHost,
  input: string,
  options: SendComposerOptions = {}
): Promise<void> {
  const { isResume = false, chatMcpServers: chatMcpServersOverride } = options;
  const { imageAttachments = [], documentAttachments = [] } = options;
  const attachmentFailures = options.attachmentFailures ?? [];
  const submittedAtMs = Date.now();
  const prepared = await prepareSubmit(host, input, options);
  if (!prepared) return;
  const { command, currentState, trimmed, text, hookContextMessages } = prepared;
  const { modelText, submitOptions } = text;

  const skillArgumentBinding = await activateInvokedSkill(host, command, trimmed);
  // Every active skill's body: the run entry writes the ones history lacks.
  const skillBodies = (host.deps.skillService?.renderActiveBodies?.() ?? []).map(
    (body) => body.text
  );
  const commandContext = buildComposerCommandContext(command.commandHint);
  const skillActive = host.deps.skillService?.hasSessionActiveSkills?.() ?? false;
  const skillPolicyInputs = host.deps.skillService?.getActiveSkillPolicyInputs?.() ?? [];
  const turnAttachments = await prepareTurnAttachments(host, {
    state: currentState,
    isResume,
    imageAttachments,
    documentAttachments,
    failures: attachmentFailures
  });
  const skillTurnDirectives = buildSkillTurnDirectives({
    activeSkills: skillPolicyInputs,
    messages: host.store.getState().messages,
    hasDocumentAttachments: turnAttachments.documents.length > 0
  });

  const { epoch, userRowId } = admitSubmit(host, {
    currentState,
    isResume,
    submittedText: text.submittedText,
    transcriptText: text.transcriptText,
    userImageAttachments: turnAttachments.userImageAttachments,
    documentSummaries: turnAttachments.documents.map(toStoreDocumentAttachment),
    submitOptions
  });

  if (userRowId) {
    holdUnsentSubmit(host, {
      sessionId: currentState.sessionId,
      userRowId,
      epoch,
      modelText,
      imageAttachments: turnAttachments.imageAttachments,
      commandContext,
      documentContext: turnAttachments.documentContext,
      skillArgumentBinding,
      ...turnAttachmentFacts(turnAttachments),
      ...submitUntrustedFields(submitOptions, modelText),
      attachmentSourcePaths: attachmentSourcePathsOf(turnAttachments)
    });
  }

  // Admitted (row shown, phase "working"): host readiness is awaited here,
  // bounded, never before admission. A Stop while waiting ends the submit
  // before it took a KV slot or built anything.
  await awaitSubmitReadiness([hostKeyReadinessGate, ...(host.deps.submitReadiness ?? [])]);
  if (epoch !== host.getEpoch()) {
    await keepUnsentSubmits(host, epoch + 1);
    if (turnAttachments.releaseIds.length > 0) {
      await host.deps.attachments?.releaseRun(turnAttachments.releaseIds);
    }
    return;
  }

  try {
    await runSubmitTurn(host, {
      submittedAtMs,
      currentState,
      isResume,
      modelText,
      turnAttachments,
      commandContext,
      skillArgumentBinding,
      skillBodies,
      hookContextMessages,
      skillTurnDirectives,
      skillActive,
      chatMcpServersOverride,
      submitOptions,
      goalPinned: command.goalPinned,
      epoch,
      userRowId
    });
  } catch (error) {
    if (epoch !== host.getEpoch()) return;
    reportSubmitFailure(host, error);
  } finally {
    await settleSubmit(host, epoch, turnAttachments.releaseIds);
  }
}
