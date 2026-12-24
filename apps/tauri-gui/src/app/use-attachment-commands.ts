/**
 * Composer attachment wiring: one `AttachmentController` per chat store,
 * the native picker/drop bridge when running inside Tauri, and the
 * session-scoped lifecycle (drafts are cleared + detached when the live
 * session changes — a new chat or a switch never inherits them).
 */

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
  AttachmentController,
  type NativeAttachmentGrant
} from "../application/attachment-controller.js";
import type { AttachmentDraft, AttachmentState } from "../application/attachment-store.js";
import type { ChatStore, SendMessageResult } from "../application/chat-store.js";
import type { StagedAttachment, StartChatPort } from "../application/start-chat.js";
import {
  attachChatFileFromGrant,
  desktopBridgeAvailable,
  pickChatAttachments
} from "../infrastructure/tauri/desktop-bridge.js";
import { readFileBase64, type ChatAttachmentActions } from "../features/chat/Attachments.js";
import { uiText } from "../i18n/ui-text.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";

export interface AttachmentCommands {
  attachments: AttachmentState;
  attachmentActions: ChatAttachmentActions;
  /** Ids to send (a provisional reference is admitted first), or why the send must wait. */
  prepareSend: () => Promise<PreparedSend>;
  /** Reconcile drafts with the send outcome (consume ids / mark expired). */
  settleSend: (ids: readonly string[], result: SendMessageResult) => void;
  /** Uploads files staged on a start screen into the focused chat; why it failed, null when all are admitted. */
  attachStaged: StartChatPort["attachStaged"];
  /** Holds a failed start's uploads for its chat until that one is in front. */
  returnFiles: StartChatPort["returnFiles"];
  /** Runs a chat start without the focus switch it causes clearing the staged uploads. */
  holdAcrossSwitch: StartChatPort["hold"];
}

export type PreparedSend = { ok: true; ids: string[] } | { ok: false; reason: string };

export const ATTACHMENTS_UPLOADING_REASON = uiText("app.errors.attachmentsUploading");

function createPreviewUrl(file: File): string | undefined {
  return typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined;
}

function revokePreviewUrl(url: string): void {
  if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
}

interface KeptForChat {
  /** Admitted uploads of a failed start. */
  drafts: AttachmentDraft[];
  /** Files a start never uploaded. */
  staged: StagedAttachment[];
}

/** Uploads staged files into `sessionId` (or the focused chat); answers the drafts made. */
async function uploadStaged(
  controller: AttachmentController,
  items: readonly StagedAttachment[],
  sessionId: string | null
): Promise<string[]> {
  const scope = sessionId ?? undefined;
  const files = items.flatMap((item) => (item.file ? [item.file] : []));
  const grants = items.flatMap((item) => (item.grant ? [item.grant] : []));
  const made = await Promise.all([
    controller.attachFiles(files, scope),
    controller.attachGrants(grants, scope)
  ]);
  return made.flat();
}

/**
 * The files of a chat start: uploaded only while its chat is in front, and held for that chat
 * when another one is.
 */
function useStartFiles(chatStore: ChatStore, controller: AttachmentController) {
  // What a start could not leave in its chat because another one was in front.
  const keptForChat = useRef(new Map<string, KeptForChat>());

  const restoreFor = useCallback(
    (sessionId: string | null): void => {
      if (sessionId === null) return;
      const kept = keptForChat.current.get(sessionId);
      keptForChat.current.delete(sessionId);
      if (!kept) return;
      controller.restore(kept.drafts);
      void uploadStaged(controller, kept.staged, sessionId);
    },
    [controller]
  );

  const keep = useCallback((sessionId: string, more: Partial<KeptForChat>) => {
    const held = keptForChat.current.get(sessionId) ?? { drafts: [], staged: [] };
    keptForChat.current.set(sessionId, {
      drafts: [...held.drafts, ...(more.drafts ?? [])],
      staged: [...held.staged, ...(more.staged ?? [])]
    });
  }, []);

  const attachStaged = useCallback<AttachmentCommands["attachStaged"]>(
    async (items, sessionId) => {
      // Files go into a chat only while it is in front; otherwise they wait for it.
      if (sessionId !== null && chatStore.getSnapshot().focusedSessionId !== sessionId) {
        keep(sessionId, { staged: [...items] });
        return { failure: uiText("app.errors.messageNotSent"), ids: [] };
      }
      const made = await uploadStaged(controller, items, sessionId);
      const own = controller.getSnapshot().drafts.filter((draft) => made.includes(draft.clientId));
      const failed = own.find((draft) => draft.status === "error");
      if (!failed) return { failure: null, ids: own.flatMap((draft) => draft.ipcId ?? []) };
      for (const draft of own) controller.remove(draft.clientId);
      return { failure: failed.error ?? uiText("app.errors.messageNotSent"), ids: [] };
    },
    [chatStore, controller, keep]
  );

  const returnFiles = useCallback<AttachmentCommands["returnFiles"]>(
    (sessionId, ids) => {
      if (chatStore.getSnapshot().focusedSessionId === sessionId) return;
      const drafts = controller.take(ids);
      if (drafts.length > 0) keep(sessionId, { drafts });
    },
    [chatStore, controller, keep]
  );

  return { attachStaged, returnFiles, restoreFor };
}

export function useAttachmentCommands(
  chatStore: ChatStore,
  connectionId: string | null,
  focusedSessionId: string | null
): AttachmentCommands {
  const connectionRef = useRef(connectionId);
  useEffect(() => {
    connectionRef.current = connectionId;
  }, [connectionId]);
  const native = desktopBridgeAvailable();

  const controller = useMemo(
    () =>
      new AttachmentController({
        execute: (method, params, sessionId) =>
          chatStore.executeRaw(method, params, sessionId ? { sessionId } : undefined),
        readBase64: readFileBase64,
        createPreviewUrl,
        revokePreviewUrl,
        ...(native
          ? {
              attachFromGrant: (grantId: string, sessionId?: string) => {
                const id = connectionRef.current;
                if (!id) return Promise.reject(new Error(uiText("app.errors.runtimeNotConnected")));
                const scope = sessionId ?? chatStore.sessionScopeFor("attach");
                return attachChatFileFromGrant(id, grantId, scope);
              }
            }
          : {})
      }),
    [chatStore, native]
  );
  useEffect(() => () => controller.dispose(), [controller]);
  const attachments = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  const { attachStaged, returnFiles, restoreFor } = useStartFiles(chatStore, controller);

  // Drafts belong to the session they were made in.
  const sessionRef = useRef(focusedSessionId);
  const handoff = useRef(false);
  useEffect(() => {
    const previous = sessionRef.current;
    sessionRef.current = focusedSessionId;
    if (handoff.current) return;
    if (previous !== null && focusedSessionId !== null && previous !== focusedSessionId) {
      controller.clearAll();
    }
    restoreFor(focusedSessionId);
  }, [controller, focusedSessionId, restoreFor]);

  const attachmentActions = useMemo<ChatAttachmentActions>(
    () => ({
      attachFiles: (files) => void controller.attachFiles(files),
      reject: (label, reason) => controller.reject(label, reason),
      retry: (clientId) => void controller.retry(clientId),
      remove: (clientId) => controller.remove(clientId),
      setProvisional: (entry) => controller.setProvisional(entry),
      adoptAdmitted: (result) => {
        const read = controller.adoptAdmitted(result);
        return read.ok ? { ok: true } : { ok: false, reason: read.reason };
      },
      ...(native
        ? {
            native: {
              pick: () => {
                void pickChatAttachments()
                  .then((picked) => controller.attachGrants(picked))
                  .catch((error: unknown) =>
                    controller.reject(
                      uiText("app.errors.filePicker"),
                      unknownErrorMessage(error, uiText("app.errors.filePickerUnavailable"))
                    )
                  );
              },
              attachGrants: (grants: NativeAttachmentGrant[]) =>
                void controller.attachGrants(grants)
            }
          }
        : {})
    }),
    [controller, native]
  );

  const prepareSend = useCallback<AttachmentCommands["prepareSend"]>(async () => {
    if (controller.uploading()) return { ok: false, reason: ATTACHMENTS_UPLOADING_REASON };
    const admitted = await controller.admitProvisional();
    if (admitted && !admitted.ok) return { ok: false, reason: admitted.reason };
    return { ok: true, ids: controller.readyIds() };
  }, [controller]);

  const settleSend = useCallback<AttachmentCommands["settleSend"]>(
    (ids, result) => {
      if (result.ok) controller.markSent(ids);
      else if (result.code === "attachment_missing") {
        controller.markMissing(
          result.missing ?? ids,
          result.reason ?? uiText("app.errors.attachmentExpired")
        );
      }
    },
    [controller]
  );

  const holdAcrossSwitch = useCallback<AttachmentCommands["holdAcrossSwitch"]>(async (run) => {
    handoff.current = true;
    try {
      return await run();
    } finally {
      handoff.current = false;
    }
  }, []);

  return {
    returnFiles,
    attachments,
    attachmentActions,
    prepareSend,
    settleSend,
    attachStaged,
    holdAcrossSwitch
  };
}
