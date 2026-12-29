import { APPROVAL_MODES, parseApprovalMode } from "../../permissions/approval-mode.js";
import { setSessionApprovalMode } from "../../agent/session/session-approval-mode.js";
import { resolvePlanApprovalAction } from "./plan-approval-processor.js";
import { resolveGenerationResumePolicy } from "../../agent/generation-resume-policy.js";
import type { ComposerCommandHint } from "../../agent/commands.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { SendComposerOptions } from "../../agent/composer/send-composer.js";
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
import {
  revertCheckpointFile,
  rewindTo,
  type RevertFileParams,
  type RewindParams
} from "./checkpoint-rewind-actions.js";
import {
  clearComposerQueue,
  steerComposerQueue,
  updateComposerQueue
} from "./generation-queue-actions.js";
import { rejectUnavailableModel } from "./generation-model-preflight.js";
import { rejectRunElsewhere } from "./generation-run-claim.js";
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

    case "updateComposerQueue":
      return { handled: true, result: updateComposerQueue(deps, params) };

    case "setApprovalMode":
      return { handled: true, result: setApprovalMode(context, params) };

    case "resolvePlanApproval":
      return resolvePlanApprovalAction(deps, params, context.signal);

    case "steerComposerQueue":
      return { handled: true, result: steerComposerQueue(deps, params) };

    case "rewindTo":
      return { handled: true, result: rewindTo(deps, params as RewindParams) };
    case "revertCheckpointFile":
      return {
        handled: true,
        result: revertCheckpointFile(deps, params as RevertFileParams)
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

/** A resend runs on its own; a failure to start ends the run and says why. */
function reportFailedResend(
  deps: Pick<IpcServerDeps, "store">,
  sendPromise: Promise<unknown>,
  action: "regenerateResponse" | "editUserMessage"
): void {
  void sendPromise.catch((error) => {
    console.error(`[ipc-server] ${action} failed:`, error);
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

  const sendPromise = deps.agentController.sendComposer(userMessage.text, {
    ...resentOrigin(userMessage),
    imageAttachments: readmitted.images,
    documentAttachments: readmitted.documents,
    ...(readmitted.failures.length > 0 ? { attachmentFailures: readmitted.failures } : {})
  });
  reportFailedResend(deps, sendPromise, "regenerateResponse");
  releaseAfterRun(deps.attachments, readmitted.ids, sendPromise);
  return { success: true };
}

async function editUserMessage(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "store"
  >,
  params: EditUserMessageParams
): Promise<unknown> {
  if (deps.store.getState().generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }
  const elsewhere = rejectRunElsewhere(deps);
  if (elsewhere) return elsewhere;
  const state = deps.store.getState();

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
  reportFailedResend(deps, sendPromise, "editUserMessage");
  releaseAfterRun(deps.attachments, runIds, sendPromise);
  return { success: true };
}
