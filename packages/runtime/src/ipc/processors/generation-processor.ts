import { commitsSinceRun } from "./commits-that-stay.js";
import { APPROVAL_MODES, parseApprovalMode } from "../../permissions/approval-mode.js";
import { setSessionApprovalMode } from "../../agent/session/session-approval-mode.js";
import { resolvePlanApprovalAction } from "./plan-approval-processor.js";
import { resolveGenerationResumePolicy } from "../../agent/generation-resume-policy.js";
import {
  assertLatestAssistantExchange,
  reattachUserMessageMedia,
  truncateToUserMessage
} from "../../agent/user-message-resubmit.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_GENERATION_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import {
  editUserMessage,
  reportFailedResend,
  resentOrigin,
  type EditUserMessageParams
} from "./edit-user-message.js";
import { refreshOwnPage } from "../../tools/browser-pane/browser-pane-edit-refresh.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import { releaseAfterRun } from "./generation-attachments.js";
import {
  previewRewind,
  revertCheckpointFile,
  undoneCheckpointFiles,
  rewindTo,
  type RevertFileParams,
  type RewindParams
} from "./checkpoint-rewind-actions.js";
import { undoRewind, type UndoRewindParams } from "./checkpoint-rewind-undo.js";
import {
  clearComposerQueue,
  steerComposerQueue,
  updateComposerQueue
} from "./generation-queue-actions.js";
import { rejectUnavailableModel } from "./generation-model-preflight.js";
import { rejectRunElsewhere } from "./generation-run-claim.js";
import { admitSendOnce, type SendMessageParams } from "./generation-send.js";

export interface GenerationProcessorContext {
  deps: IpcServerDeps;
  broadcastState(): void;
  /** Fires when the caller gave up (disconnect / server deadline) — `ipc-action-deadline.ts`. */
  signal?: AbortSignal;
}

export async function handleGenerationAction(
  context: GenerationProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_GENERATION_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "sendMessage":
      return {
        handled: true,
        result: await admitSendOnce(deps, params as SendMessageParams, context.signal)
      };

    case "clearComposerQueue":
      return { handled: true, result: clearComposerQueue(deps, params) };

    case "updateComposerQueue":
      return { handled: true, result: updateComposerQueue(deps, params) };

    case "setApprovalMode":
      return { handled: true, result: setApprovalMode(context, params) };

    case "resolvePlanApproval":
      return resolvePlanApprovalAction(deps, params, context.signal);

    case "steerComposerQueue":
      return { handled: true, result: steerComposerQueue(deps, params) };

    case "rewindTo":
    case "undoRewind":
    case "revertCheckpointFile": {
      const result = await checkpointAction(deps, method, params);
      showRestoredPage(deps, result);
      return { handled: true, result };
    }

    case "previewRewind":
    case "undoneCheckpointFiles":
      return { handled: true, result: await checkpointAction(deps, method, params) };

    case "regenerateResponse":
      return {
        handled: true,
        result: await regenerateResponse(
          deps,
          params as { userMessageId: string; assistantMessageId: string }
        )
      };

    case "editUserMessage":
      return {
        handled: true,
        result: await editUserMessage(deps, params as EditUserMessageParams)
      };

    case "refreshWorkspaceSummary":
      return { handled: true, result: await refreshWorkspaceSummary(context, params) };

    case "cancel":
      deps.agentController.cancel();
      deps.getBrowserPane?.()?.drive.reset();
      return { handled: true, result: { success: true } };

    case "resume":
      return { handled: true, result: await resumeGeneration(deps) };

    case "clearMessages":
      deps.store.setState((prev) => ({
        ...prev,
        messages: prev.messages.filter((message) => message.role === "system"),
        composerQueue: []
      }));
      return { handled: true, result: { success: true } };
  }

  return { handled: false };
}

async function checkpointAction(
  deps: IpcServerDeps,
  method:
    "rewindTo" | "previewRewind" | "undoRewind" | "revertCheckpointFile" | "undoneCheckpointFiles",
  params: unknown
): Promise<unknown> {
  switch (method) {
    case "rewindTo": {
      const rewind = params as RewindParams;
      return rewindTo(deps, rewind, await commitsSinceRun(deps.checkpointManager, rewind.runId));
    }
    case "previewRewind":
      return previewRewind(deps, params as { runId: string });
    case "undoRewind":
      return undoRewind(deps, params as UndoRewindParams);
    case "revertCheckpointFile":
      return revertCheckpointFile(deps, params as RevertFileParams);
    case "undoneCheckpointFiles":
      return undoneCheckpointFiles(deps, params as { runId: string });
  }
}

/** The pane shows the project's page as the restore left it. */
function showRestoredPage(deps: IpcServerDeps, result: unknown): void {
  const pane = deps.getBrowserPane?.();
  const manager = deps.checkpointManager;
  if (!pane || !manager || asRecordOrEmpty(result).success !== true) return;
  const { sessionId } = deps.store.getState();
  void refreshOwnPage({ sessionId, workspaceRoot: manager.workspaceRoot, pane }, Date.now);
}

function setApprovalMode(context: GenerationProcessorContext, params: unknown): unknown {
  const mode = parseApprovalMode((params as { mode?: unknown } | undefined)?.mode);
  if (!mode) return { success: false, reason: `mode must be ${APPROVAL_MODES.join("|")}` };
  setSessionApprovalMode(context.deps.store, mode);
  // No new message, so no autosave: a chat reopened after a crash must not allow more than picked.
  context.deps.persistSession?.();
  context.broadcastState();
  return { success: true };
}

async function refreshWorkspaceSummary(
  context: GenerationProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.refreshWorkspaceSummary) return { success: false, reason: "refresh not available" };
  const { workspaceRoot } = (params ?? {}) as { workspaceRoot?: string };
  await deps.refreshWorkspaceSummary(workspaceRoot);
  context.broadcastState();
  return { success: true };
}

async function resumeGeneration(
  deps: Pick<IpcServerDeps, "agentController" | "claimForRun" | "store">
): Promise<unknown> {
  const elsewhere = rejectRunElsewhere(deps);
  if (elsewhere) return elsewhere;
  const resumePolicy = resolveGenerationResumePolicy(deps.store.getState());
  if (!resumePolicy.canResume) {
    return {
      success: false,
      reason: resumePolicy.unavailableReason ?? "No interrupted generation to continue"
    };
  }
  await deps.agentController.sendComposer("", { isResume: true });
  return { success: true };
}

async function regenerateResponse(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "store"
  >,
  params: { userMessageId: string; assistantMessageId: string }
): Promise<unknown> {
  const { userMessageId, assistantMessageId } = params;
  if (deps.store.getState().generating) {
    return { success: false, reason: "generation in progress" };
  }
  const elsewhere = rejectRunElsewhere(deps);
  if (elsewhere) return elsewhere;
  const state = deps.store.getState();
  // Before the exchange is truncated: a refused pick must not cost history.
  const unavailable = await rejectUnavailableModel(deps);
  if (unavailable) return unavailable;

  const userIndex = state.messages.findIndex(
    (message) => message.id === userMessageId && message.role === "user"
  );
  if (userIndex < 0) {
    throw new Error("Unable to find the exchange to regenerate");
  }
  assertLatestAssistantExchange(state.messages, userIndex, assistantMessageId);

  const { userMessage } = truncateToUserMessage(
    {
      store: deps.store,
      truncateConversationHistory: (messages, previous) =>
        deps.agentController.truncateConversationHistory(messages, previous)
    },
    userMessageId
  );

  if (
    !userMessage.text.trim() &&
    !userMessage.attachmentPaths?.length &&
    !userMessage.documentAttachments?.length
  ) {
    throw new Error("Cannot regenerate an empty message");
  }

  const readmitted = await reattachUserMessageMedia(deps.attachments, userMessage, state.sessionId);

  const sendPromise = deps.agentController.sendComposer(userMessage.modelText ?? userMessage.text, {
    ...resentOrigin(userMessage),
    imageAttachments: readmitted.images,
    documentAttachments: readmitted.documents,
    ...(readmitted.failures.length > 0 ? { attachmentFailures: readmitted.failures } : {})
  });
  reportFailedResend(deps, sendPromise, "regenerateResponse");
  releaseAfterRun(deps.attachments, readmitted.ids, sendPromise);
  return { success: true };
}
