/**
 * Replacing an earlier user message and running again, and what that shares with a regenerate:
 * the sender a re-send keeps and the report of a start that failed.
 */

import type { ComposerCommandHint } from "../../agent/commands.js";
import type { SendComposerOptions } from "../../agent/composer/send-composer.js";
import {
  reattachUserMessageMedia,
  truncateToUserMessage
} from "../../agent/user-message-resubmit.js";
import type { ReadmitResult } from "../../attachments/attachment-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { commitsSinceRun, noteCommitsThatStay } from "./commits-that-stay.js";
import {
  noticeRestoredFiles,
  restoreCheckpointFiles,
  type RestoredFiles,
  type RewindParams
} from "./checkpoint-rewind-actions.js";
import {
  collectComposerAttachmentIds,
  releaseAfterRun,
  resolveAttachmentsForSend
} from "./generation-attachments.js";
import { rejectUnavailableModel } from "./generation-model-preflight.js";
import { rejectRunElsewhere } from "./generation-run-claim.js";

export interface EditUserMessageParams {
  messageId: string;
  text: string;
  attachments?: string[];
  chatMcpServers?: string[];
  commandHint?: ComposerCommandHint;
  goal?: boolean;
  /** When true, keep original message attachments if the edit has none of its own. */
  keepOriginalAttachments?: boolean;
  /** Also put the files back to before the edited message. */
  restoreFiles?: boolean;
  onChanged?: RewindParams["onChanged"];
}

type EditDeps = Pick<
  IpcServerDeps,
  | "agentController"
  | "attachments"
  | "checkpointManager"
  | "claimForRun"
  | "gatewayForProvider"
  | "getSettings"
  | "persistSession"
  | "store"
>;

/** A resend runs on its own; a failure to start ends the run and says why. */
export function reportFailedResend(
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
  row: Pick<StoreMessage, "fromSession" | "pullRequestNews" | "untrustedInput">
): Pick<SendComposerOptions, "fromSession" | "pullRequestNews" | "untrustedInput"> {
  return {
    ...(row.fromSession ? { fromSession: row.fromSession } : {}),
    ...(row.pullRequestNews ? { pullRequestNews: row.pullRequestNews } : {}),
    ...(row.untrustedInput ? { untrustedInput: row.untrustedInput } : {})
  };
}

/** The last step that can refuse: once the files are back, the edit goes through. */
function restoreBeforeEdit(
  deps: EditDeps,
  params: EditUserMessageParams
): RestoredFiles | { success: false; reason: string; changedFiles?: string[] } {
  const state = deps.store.getState();
  // Asked again here: a run may have started while the model and attachments were checked.
  if (state.generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }
  const target = state.messages.find(
    (message) => message.id === params.messageId && message.role === "user"
  );
  if (!target) throw new Error("Unable to find the user message to edit");
  if (!target.checkpointRunId) {
    return {
      success: false,
      reason: "This message has no checkpoint, so its files cannot be restored"
    };
  }
  const manager = deps.checkpointManager;
  if (!manager) return { success: false, reason: "checkpoints unavailable" };
  return restoreCheckpointFiles(manager, state.sessionId, target.checkpointRunId, params.onChanged);
}

/** The edit's own attachments, else the original message's unless the client dropped them. */
async function editedMedia(
  deps: EditDeps,
  params: EditUserMessageParams,
  own: Pick<ReadmitResult, "images" | "documents" | "ids">,
  original: StoreMessage,
  sessionId: string
): Promise<ReadmitResult> {
  const hasOriginal =
    (original.attachmentPaths?.length ?? 0) > 0 || (original.documentAttachments?.length ?? 0) > 0;
  if (params.keepOriginalAttachments !== false && own.ids.length === 0 && hasOriginal) {
    return reattachUserMessageMedia(deps.attachments, original, sessionId);
  }
  return { ...own, failures: [] };
}

export async function editUserMessage(
  deps: EditDeps,
  params: EditUserMessageParams
): Promise<unknown> {
  if (deps.store.getState().generating) {
    return { success: false, reason: "generation in progress — stop it first" };
  }
  const elsewhere = rejectRunElsewhere(deps);
  if (elsewhere) return elsewhere;
  const { sessionId } = deps.store.getState();

  const text = (params.text ?? "").trim();
  const explicitIds = collectComposerAttachmentIds(params);
  if (!text && explicitIds.length === 0) {
    return { success: false, reason: "empty message" };
  }
  const unavailable = await rejectUnavailableModel(deps);
  if (unavailable) return unavailable;

  const resolved = await resolveAttachmentsForSend(deps.attachments, explicitIds);
  if (!resolved.ok) return resolved.result;

  const edited = deps.store.getState().messages.find(({ id }) => id === params.messageId);
  const commits = await commitsSinceRun(deps.checkpointManager, edited?.checkpointRunId);
  const restored = params.restoreFiles ? restoreBeforeEdit(deps, params) : undefined;
  if (restored && !restored.success) return restored;

  const { userMessage } = truncateToUserMessage(
    {
      store: deps.store,
      truncateConversationHistory: (messages, previous) =>
        deps.agentController.truncateConversationHistory(messages, previous)
    },
    params.messageId
  );
  if (restored) noticeRestoredFiles(deps.store, restored, true);
  noteCommitsThatStay(deps, commits);
  if (restored) {
    // The files are restored already; a chat that came back whole would describe changes long undone.
    deps.persistSession?.();
  }
  deps.attachments?.markSent(explicitIds);

  const media = await editedMedia(
    deps,
    params,
    { images: resolved.images, documents: resolved.documents, ids: [...explicitIds] },
    userMessage,
    sessionId
  );
  if (!text && media.images.length === 0 && media.documents.length === 0) {
    return { success: false, reason: "empty message after truncate" };
  }

  const sendPromise = deps.agentController.sendComposer(text || userMessage.text, {
    ...resentOrigin(userMessage),
    imageAttachments: media.images,
    documentAttachments: media.documents,
    ...(media.failures.length > 0 ? { attachmentFailures: media.failures } : {}),
    ...(params.commandHint?.id ? { commandHint: params.commandHint } : {}),
    ...(Array.isArray(params.chatMcpServers) ? { chatMcpServers: params.chatMcpServers } : {}),
    ...(params.goal ? { goal: true } : {})
  });
  reportFailedResend(deps, sendPromise, "editUserMessage");
  releaseAfterRun(deps.attachments, media.ids, sendPromise);
  return { success: true };
}
