/**
 * `AgentController.sendComposer` glue, extracted so the controller method
 * becomes a thin delegate. Handles input parsing / slash commands / resume
 * attachment recovery / hooks, then hands off to the chat-plan, prompt, and
 * orchestrator stages before the shared try/catch/finally.
 */

import type { ImageAttachment } from "../../image/types.js";
import type { AgentState } from "../../contracts/agent-state.js";
import { buildComposerCommandContext } from "../commands.js";
import { toStoreDocumentAttachment } from "./composer-resume.js";
import { ensureTodoObligationEpoch } from "../presentation/todo-obligation-scope.js";
import { prepareTurnAttachments, turnAttachmentFacts } from "./send-composer-attachments.js";
import { buildSkillTurnDirectives } from "../../skills/skill-turn-directives.js";
import { AnchorStateManager } from "../../workspace/anchor-state-manager.js";
import {
  formatProviderError,
  normalizeProviderError,
  providerErrorNoticePhrase
} from "../../provider/provider-errors.js";
import { failureNoticeExtras } from "../../provider/provider-failure-remedy.js";
import { holdUnsentSubmit, keepUnsentSubmits } from "./send-composer-unsent.js";
import { submitUntrustedFields } from "./send-composer-seed.js";
import { awaitSubmitReadiness } from "../submit-readiness.js";
import { hostKeyReadinessGate } from "../../provider/host-key-handoff.js";
import type { SendComposerHost } from "./send-composer-host.js";
import type { SendComposerOptions } from "./send-composer-submit-text.js";
import { activateInvokedSkill, prepareSubmit } from "./send-composer-prepare.js";
import {
  type SubmitOptionsSettled,
  type SubmitTurnArgs,
  attachmentSourcePathsOf,
  runSubmitTurn
} from "./send-composer-turn.js";

export type { SendComposerOptions } from "./send-composer-submit-text.js";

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
    lastRunOutcome: undefined,
    pullRequestWaits: undefined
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
  host.store.applyResume();
  return { epoch, userRowId: undefined };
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

/** The admitted row stays retractable until its turn reaches the model. */
function holdAdmittedSubmit(
  host: SendComposerHost,
  held: {
    sessionId: AgentState["sessionId"];
    userRowId: string;
    epoch: number;
    modelText: string;
    turnAttachments: SubmitTurnArgs["turnAttachments"];
    commandContext: string | undefined;
    skillArgumentBinding: string | undefined;
    submitOptions: SubmitOptionsSettled;
  }
): void {
  const { turnAttachments, modelText, commandContext, skillArgumentBinding } = held;
  holdUnsentSubmit(host, {
    sessionId: held.sessionId,
    userRowId: held.userRowId,
    epoch: held.epoch,
    modelText,
    imageAttachments: turnAttachments.imageAttachments,
    commandContext,
    documentContext: turnAttachments.documentContext,
    skillArgumentBinding,
    ...turnAttachmentFacts(turnAttachments),
    ...submitUntrustedFields(held.submitOptions, modelText),
    attachmentSourcePaths: attachmentSourcePathsOf(turnAttachments)
  });
}

/** Waits for the host to be ready; true when a Stop ended the submit meanwhile (its holds are released). */
async function stoppedBeforeReady(
  host: SendComposerHost,
  epoch: number,
  releaseIds: readonly string[]
): Promise<boolean> {
  await awaitSubmitReadiness([hostKeyReadinessGate, ...(host.deps.submitReadiness ?? [])]);
  if (epoch === host.getEpoch()) return false;
  await keepUnsentSubmits(host, epoch + 1);
  if (releaseIds.length > 0) {
    await host.deps.attachments?.releaseRun(releaseIds);
  }
  return true;
}

/** What the turn reads of the session's active skills. */
function activeSkillState(host: SendComposerHost) {
  // Every active skill's body: the run entry writes the ones history lacks.
  const skillBodies = (host.deps.skillService?.renderActiveBodies?.() ?? []).map(
    (body) => body.text
  );
  const skillActive = host.deps.skillService?.hasSessionActiveSkills?.() ?? false;
  const skillPolicyInputs = host.deps.skillService?.getActiveSkillPolicyInputs?.() ?? [];
  return { skillBodies, skillActive, skillPolicyInputs };
}

/** The submit's attachments as this turn's model gets them, and what the active skills say about them. */
async function prepareAttachmentTurn(
  host: SendComposerHost,
  turn: {
    state: AgentState;
    isResume: boolean;
    options: SendComposerOptions;
    skillPolicyInputs: ReturnType<typeof activeSkillState>["skillPolicyInputs"];
  }
) {
  const { imageAttachments = [], documentAttachments = [] } = turn.options;
  const turnAttachments = await prepareTurnAttachments(host, {
    state: turn.state,
    isResume: turn.isResume,
    imageAttachments,
    documentAttachments,
    failures: turn.options.attachmentFailures ?? []
  });
  const skillTurnDirectives = buildSkillTurnDirectives({
    activeSkills: turn.skillPolicyInputs,
    messages: host.store.getState().messages,
    hasDocumentAttachments: turnAttachments.documents.length > 0
  });
  return { turnAttachments, skillTurnDirectives };
}

export async function sendComposerImpl(
  host: SendComposerHost,
  input: string,
  options: SendComposerOptions = {}
): Promise<void> {
  const { isResume = false, chatMcpServers: chatMcpServersOverride } = options;
  const submittedAtMs = Date.now();
  const prepared = await prepareSubmit(host, input, options);
  if (!prepared) return;
  const { command, currentState, trimmed, text, hookContextMessages } = prepared;
  const { modelText, submitOptions } = text;

  const skillArgumentBinding = await activateInvokedSkill(host, command, trimmed);
  const { skillBodies, skillActive, skillPolicyInputs } = activeSkillState(host);
  const commandContext = buildComposerCommandContext(command.commandHint);
  const grants = host.deps.sessionShellGrants;
  if (grants && !isResume) grants.commitOrdered = command.commandHint?.id === "commit";
  const { turnAttachments, skillTurnDirectives } = await prepareAttachmentTurn(host, {
    state: currentState,
    isResume,
    options,
    skillPolicyInputs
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
    holdAdmittedSubmit(host, {
      sessionId: currentState.sessionId,
      userRowId,
      epoch,
      modelText,
      turnAttachments,
      commandContext,
      skillArgumentBinding,
      submitOptions
    });
  }

  // Admitted (row shown, phase "working"): host readiness is awaited here,
  // bounded, never before admission. A Stop while waiting ends the submit
  // before it took a KV slot or built anything.
  if (await stoppedBeforeReady(host, epoch, turnAttachments.releaseIds)) return;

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
