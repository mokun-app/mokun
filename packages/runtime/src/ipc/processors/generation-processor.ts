import { APPROVAL_MODES, parseApprovalMode } from "../../permissions/approval-mode.js";
import { setSessionApprovalMode } from "../../agent/session-approval-mode.js";
import { resolvePlanApprovalAction } from "./plan-approval-processor.js";
import { normalizeComposerQueueItem } from "../../agent/composer-queue.js";
import { resolveGenerationResumePolicy } from "../../agent/generation-resume-policy.js";
import type { ComposerCommandHint } from "../../agent/commands.js";
import type { StoreMessage } from "../../agent/agent-store-types.js";
import type { SendComposerOptions } from "../../agent/send-composer.js";
import {
  assertLatestAssistantExchange,
  reattachUserMessageMedia,
  truncateToUserMessage
} from "../../agent/user-message-resubmit.js";
import type { ReadmitFailure } from "../../attachments/attachment-types.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_GENERATION_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import {
  collectComposerAttachmentIds,
  releaseAfterRun,
  resolveAttachmentsForSend
} from "./generation-attachments.js";
import { rejectUnavailableModel } from "./generation-model-preflight.js";
import { admitSendOnce, type SendMessageParams } from "./generation-send.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface GenerationProcessorContext {
  deps: IpcServerDeps;
  broadcastState(): void;
  /** Fires when the caller gave up (disconnect / server deadline) — `ipc-action-deadline.ts`. */
  signal?: AbortSignal;
}

interface EditUserMessageParams {
  messageId: string;
  text: string;
  attachments?: string[];
  chatMcpServers?: string[];
  commandHint?: ComposerCommandHint;
  goal?: boolean;
  /** When true, keep original message attachments if the edit has none of its own. */
  keepOriginalAttachments?: boolean;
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

    case "updateComposerQueue": {
      const text =
        typeof (params as { text?: unknown })?.text === "string"
          ? (params as { text: string }).text
          : "";
      const queue = deps.store.getState().composerQueue ?? [];
      const id = queueItemIdParam(params);
      const current = id === undefined ? queue[0] : queue.find((item) => item.id === id);
      if (!current) {
        return { handled: true, result: { success: false, reason: "no queued message" } };
      }
      const next = normalizeComposerQueueItem({
        text,
        id: current.id,
        now: current.queuedAt,
        ...(current.imageAttachmentIds ? { imageAttachmentIds: current.imageAttachmentIds } : {}),
        ...(current.documentAttachmentIds
          ? { documentAttachmentIds: current.documentAttachmentIds }
          : {}),
        ...(current.chatMcpServers ? { chatMcpServers: current.chatMcpServers } : {}),
        ...(current.commandHint !== undefined ? { commandHint: current.commandHint } : {}),
        ...(current.goal ? { goal: true } : {}),
        ...(current.steer ? { steer: true } : {}),
        ...(current.fromSession ? { fromSession: current.fromSession } : {}),
        ...(current.untrustedInput ? { untrustedInput: current.untrustedInput } : {})
      });
      if (!next) {
        deps.agentController.clearComposerQueue(current.id);
        return { handled: true, result: { success: true, cleared: true } };
      }
      deps.agentController.replaceComposerQueueItem(next);
      return { handled: true, result: { success: true } };
    }

    case "setApprovalMode": {
      const mode = parseApprovalMode((params as { mode?: unknown } | undefined)?.mode);
      if (!mode) {
        return {
          handled: true,
          result: { success: false, reason: `mode must be ${APPROVAL_MODES.join("|")}` }
        };
      }
      setSessionApprovalMode(deps.store, mode);
      context.broadcastState();
      return { handled: true, result: { success: true } };
    }

    case "resolvePlanApproval":
      return resolvePlanApprovalAction(deps, params, context.signal);

    case "steerComposerQueue": {
      const id = queueItemIdParam(params);
      if (id === undefined) {
        return { handled: true, result: { success: false, reason: "id is required" } };
      }
      const steered = deps.agentController.steerComposerQueue(id);
      return {
        handled: true,
        result: steered.ok ? { success: true } : { success: false, reason: steered.reason }
      };
    }

    case "rewindTo":
      return { handled: true, result: rewindTo(deps, params as { runId?: string }) };
    case "revertCheckpointFile":
      return {
        handled: true,
        result: revertCheckpointFile(deps, params as { runId?: string; path?: string })
      };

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

    case "refreshWorkspaceSummary": {
      if (!deps.refreshWorkspaceSummary) {
        return { handled: true, result: { success: false, reason: "refresh not available" } };
      }
      const { workspaceRoot } = (params ?? {}) as { workspaceRoot?: string };
      await deps.refreshWorkspaceSummary(workspaceRoot);
      context.broadcastState();
      return { handled: true, result: { success: true } };
    }

    case "cancel":
      deps.agentController.cancel();
      deps.getBrowserPane?.()?.drive.reset();
      return { handled: true, result: { success: true } };

    case "resume": {
      const resumePolicy = resolveGenerationResumePolicy(deps.store.getState());
      if (!resumePolicy.canResume) {
        return {
          handled: true,
          result: {
            success: false,
            reason: resumePolicy.unavailableReason ?? "No interrupted generation to continue"
          }
        };
      }
      await deps.agentController.sendComposer("", { isResume: true });
      return { handled: true, result: { success: true } };
    }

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

function revertCheckpointFile(
  deps: IpcServerDeps,
  params: { runId?: string; path?: string }
): {
  success: boolean;
  reason?: string;
  outcome?: "restored" | "deleted";
  path?: string;
  /** Every path the undo touched — a move or a tree row is undone as a unit. */
  paths?: string[];
  remainingFiles?: number;
} {
  const runId = params.runId?.trim();
  const relPath = params.path?.trim();
  if (!runId || !relPath) {
    return { success: false, reason: "revertCheckpointFile requires runId and path" };
  }
  const manager = deps.checkpointManager;
  if (!manager) return { success: false, reason: "checkpoints unavailable" };
  if (deps.store.getState().generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }

  const result = manager.revertFile(runId, relPath);
  if ("error" in result) return { success: false, reason: result.error };
  return {
    success: true,
    outcome: result.outcome,
    path: result.relPath,
    ...(result.paths ? { paths: result.paths } : {}),
    remainingFiles: result.remainingFiles
  };
}

function rewindTo(deps: IpcServerDeps, params: { runId?: string }): unknown {
  const { runId } = params;
  if (!runId || typeof runId !== "string") {
    throw new Error("rewindTo requires runId");
  }
  const manager = deps.checkpointManager;
  if (!manager) {
    return { success: false, reason: "checkpoints unavailable" };
  }
  const state = deps.store.getState();
  if (state.generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }

  const results = manager.rewindTo(runId);
  const filesChanged = results.reduce(
    (sum, run) => sum + run.restored.length + run.deleted.length,
    0
  );
  const fileErrors = results.flatMap((run) => run.errors);
  const keptFiles = results.flatMap((run) => run.kept);
  const shellRan = results.some((run) => run.shellRan);

  const messageIndex = state.messages.findIndex(
    (message) => message.role === "user" && message.checkpointRunId === runId
  );
  let conversationRewound = false;
  if (messageIndex >= 0) {
    const retainedMessages = state.messages.slice(0, messageIndex);
    deps.store.setState((prev) => ({
      ...prev,
      messages: retainedMessages,
      streamingText: null,
      streamingReasoning: null,
      activeTool: null,
      activeToolCallId: null,
      generating: false,
      isLoading: false,
      composerQueue: []
    }));
    deps.agentController.truncateConversationHistory(retainedMessages, state.messages);
    conversationRewound = true;
  }

  deps.store.applyNotice("checkpoint_restored", {
    filesChanged,
    runs: results.length,
    conversationRewound,
    notRestored: fileErrors.length,
    ...(fileErrors.length > 0 ? { notRestoredFiles: fileErrors.join("; ") } : {}),
    shellRan
  });
  if (keptFiles.length > 0) {
    deps.store.applyNotice("checkpoint_kept", { keptFiles: keptFiles.join("; ") });
  }

  return {
    success: true,
    filesChanged,
    runsUndone: results.length,
    conversationRewound,
    shellRan,
    errors: fileErrors,
    kept: keptFiles
  };
}

/** What made the original row not purely the user's: a re-send keeps its sender and declared outside content. */
export function resentOrigin(
  row: Pick<StoreMessage, "fromSession" | "untrustedInput">
): Pick<SendComposerOptions, "fromSession" | "untrustedInput"> {
  return {
    ...(row.fromSession ? { fromSession: row.fromSession } : {}),
    ...(row.untrustedInput ? { untrustedInput: row.untrustedInput } : {})
  };
}

async function regenerateResponse(
  deps: IpcServerDeps,
  params: { userMessageId: string; assistantMessageId: string }
): Promise<unknown> {
  const { userMessageId, assistantMessageId } = params;
  const state = deps.store.getState();
  if (state.generating) {
    return { success: false, reason: "generation in progress" };
  }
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

  const sendPromise = deps.agentController.sendComposer(userMessage.text, {
    ...resentOrigin(userMessage),
    imageAttachments: readmitted.images,
    documentAttachments: readmitted.documents,
    ...(readmitted.failures.length > 0 ? { attachmentFailures: readmitted.failures } : {})
  });
  void sendPromise.catch((error) => {
    console.error("[ipc-server] regenerateResponse failed:", error);
    deps.store.setState((prev) => ({
      ...prev,
      generating: false,
      isLoading: false
    }));
    deps.store.applyNotice("start_failed", {
      source: "stream",
      detail: unknownErrorMessage(error)
    });
  });
  releaseAfterRun(deps.attachments, readmitted.ids, sendPromise);
  return { success: true };
}

async function editUserMessage(
  deps: IpcServerDeps,
  params: EditUserMessageParams
): Promise<unknown> {
  const state = deps.store.getState();
  if (state.generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }

  const text = (params.text ?? "").trim();
  const explicitIds = collectComposerAttachmentIds(params);
  if (!text && explicitIds.length === 0) {
    return { success: false, reason: "empty message" };
  }
  const unavailable = await rejectUnavailableModel(deps);
  if (unavailable) return unavailable;

  const resolved = await resolveAttachmentsForSend(deps.attachments, explicitIds);
  if (!resolved.ok) return resolved.result;

  const { userMessage } = truncateToUserMessage(
    {
      store: deps.store,
      truncateConversationHistory: (messages, previous) =>
        deps.agentController.truncateConversationHistory(messages, previous)
    },
    params.messageId
  );
  deps.attachments?.markSent(explicitIds);

  let imageAttachments = resolved.images;
  let documentAttachments = resolved.documents;
  let attachmentFailures: ReadmitFailure[] = [];
  let runIds: string[] = [...explicitIds];

  const keepOriginal = params.keepOriginalAttachments !== false;
  if (
    keepOriginal &&
    explicitIds.length === 0 &&
    ((userMessage.attachmentPaths?.length ?? 0) > 0 ||
      (userMessage.documentAttachments?.length ?? 0) > 0)
  ) {
    const readmitted = await reattachUserMessageMedia(
      deps.attachments,
      userMessage,
      state.sessionId
    );
    imageAttachments = readmitted.images;
    documentAttachments = readmitted.documents;
    attachmentFailures = readmitted.failures;
    runIds = readmitted.ids;
  }

  if (!text && imageAttachments.length === 0 && documentAttachments.length === 0) {
    return { success: false, reason: "empty message after truncate" };
  }

  const sendPromise = deps.agentController.sendComposer(text || userMessage.text, {
    ...resentOrigin(userMessage),
    imageAttachments,
    documentAttachments,
    ...(attachmentFailures.length > 0 ? { attachmentFailures } : {}),
    ...(params.commandHint?.id ? { commandHint: params.commandHint } : {}),
    ...(Array.isArray(params.chatMcpServers) ? { chatMcpServers: params.chatMcpServers } : {}),
    ...(params.goal ? { goal: true } : {})
  });
  void sendPromise.catch((error) => {
    console.error("[ipc-server] editUserMessage failed:", error);
    deps.store.setState((prev) => ({
      ...prev,
      generating: false,
      isLoading: false
    }));
    deps.store.applyNotice("start_failed", {
      source: "stream",
      detail: unknownErrorMessage(error)
    });
  });
  releaseAfterRun(deps.attachments, runIds, sendPromise);
  return { success: true };
}

/** No id means "clear all"; an id that is present but unusable is a client bug, never "clear all". */
function clearComposerQueue(
  deps: IpcServerDeps,
  params: unknown
): { success: boolean; reason?: string } {
  const rawId = (params as { id?: unknown } | undefined)?.id;
  const named = rawId !== undefined && rawId !== null;
  const id = named ? queueItemIdParam(params) : undefined;
  if (named && id === undefined) return { success: false, reason: "id must be a non-empty string" };
  deps.agentController.clearComposerQueue(id);
  return { success: true };
}

function queueItemIdParam(params: unknown): string | undefined {
  const id = (params as { id?: unknown } | undefined)?.id;
  return typeof id === "string" && id.trim() ? id : undefined;
}
