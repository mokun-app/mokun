/**
 * Sending a user message over IPC: one admission per `clientMessageId`, the
 * user row at once, and a follow-up queued while a run is generating. Shared
 * by every processor that starts a run from a request.
 */

import {
  normalizeComposerQueueItem,
  resolveComposerSendDisposition
} from "../../agent/composer-queue.js";
import type { ComposerCommandHint } from "../../agent/commands.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { throwIfIpcActionAborted } from "../ipc-action-deadline.js";
import {
  admitComposerReferences,
  collectComposerAttachmentIds,
  releaseAfterRun,
  resolveAttachmentsForSend,
  splitIdsByKind
} from "./generation-attachments.js";
import { parseCodeComments, withCodeComments } from "./code-comments.js";
import { rejectUnavailableModel } from "./generation-model-preflight.js";
import { rejectRunElsewhere } from "./generation-run-claim.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface SendMessageParams {
  text: string;
  /** Client-minted id of this user send, reused on retries (idempotent admission). */
  clientMessageId?: string;
  attachments?: string[];
  chatMcpServers?: string[];
  commandHint?: ComposerCommandHint;
  goal?: boolean;
  codeComments?: unknown;
}

export interface SendMessageResult {
  success: boolean;
  queued?: boolean;
  reason?: string;
  /** Runtime-only: the IPC layer shows `reason` in the caller's UI language, then drops this. */
  displayPhrases?: { reason: DisplayPhrase };
  /** Machine-readable refusal class (e.g. `model_not_found`). */
  code?: string;
  /** Where the user fixes a refusal (`ProviderFailureRemedy`); absent when there is nothing to open. */
  remedy?: string;
  /** This `clientMessageId` was already admitted — nothing was sent again. */
  duplicate?: boolean;
}

/**
 * A retried send (same `clientMessageId`) answers with the first admission
 * instead of sending twice — the client cannot know whether a send it gave up
 * on was admitted.
 */
export async function admitSendOnce(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "getWorkingCopyRoot"
    | "store"
    | "workspaceRoot"
  >,
  params: SendMessageParams,
  signal: AbortSignal | undefined
): Promise<SendMessageResult> {
  const ledger = deps.agentController.composerAdmissions;
  const id = typeof params.clientMessageId === "string" ? params.clientMessageId : undefined;
  if (!ledger || !id) return sendMessage(deps, params, signal);
  const admission = await ledger.admitOnce(
    id,
    () => sendMessage(deps, params, signal),
    (result) => result.success
  );
  return admission.duplicate ? { ...admission.result, duplicate: true } : admission.result;
}

/**
 * Admit at once: the user row appears and the run starts; MCP / workspace
 * readiness is awaited inside the run (`submit-readiness.ts`), never here.
 */
async function sendMessage(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "claimForRun"
    | "gatewayForProvider"
    | "getSettings"
    | "getWorkingCopyRoot"
    | "store"
    | "workspaceRoot"
  >,
  params: SendMessageParams,
  signal: AbortSignal | undefined
): Promise<SendMessageResult> {
  const unavailable = await rejectUnavailableModel(deps);
  if (unavailable) return unavailable;
  const elsewhere = rejectRunElsewhere(deps);
  if (elsewhere) return elsewhere;
  const { commandHint, chatMcpServers, goal } = params;
  let text = params.text;
  const ids = collectComposerAttachmentIds(params);
  if (deps.attachments) {
    const references = await admitComposerReferences({
      attachments: deps.attachments,
      sessionId: deps.store.getState().sessionId,
      workspaceRoot: deps.getWorkingCopyRoot?.() ?? deps.workspaceRoot,
      text
    });
    text = references.text;
    ids.push(...references.ids);
  }
  text = withCodeComments(text, parseCodeComments(params.codeComments));

  // Point of no return: nothing is admitted for a caller that already gave up.
  throwIfIpcActionAborted(signal, "sendMessage");
  // Explicit ids only: another client's pending chips are never swept in.
  deps.attachments?.markSent(ids);

  const disposition = resolveComposerSendDisposition(deps.store.getState().generating);
  if (disposition === "enqueue") {
    const queued = normalizeComposerQueueItem({
      text,
      ...splitIdsByKind(deps.attachments, ids),
      ...(Array.isArray(chatMcpServers) ? { chatMcpServers } : {}),
      ...(commandHint !== undefined ? { commandHint } : {}),
      ...(goal ? { goal: true } : {})
    });
    if (!queued) {
      return { success: false, reason: "empty message" };
    }
    deps.agentController.enqueueComposerFollowUp(queued);
    // Records stay alive until the queued item flushes.
    return { success: true, queued: true };
  }

  const resolved = await resolveAttachmentsForSend(deps.attachments, ids);
  if (!resolved.ok) return resolved.result;
  const sendPromise = deps.agentController.sendComposer(text, {
    imageAttachments: resolved.images,
    documentAttachments: resolved.documents,
    ...(commandHint?.id ? { commandHint } : {}),
    ...(Array.isArray(chatMcpServers) ? { chatMcpServers } : {}),
    ...(goal ? { goal: true } : {})
  });
  void sendPromise.catch((error) => {
    console.error("[ipc-server] sendMessage failed:", error);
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
  releaseAfterRun(deps.attachments, ids, sendPromise);
  return { success: true, queued: false };
}
