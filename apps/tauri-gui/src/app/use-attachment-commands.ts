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
import type { StartChatPort } from "../application/start-chat.js";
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
  uploadedIds: StartChatPort["uploadedIds"];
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
        execute: (method, params) => chatStore.executeRaw(method, params),
        readBase64: readFileBase64,
        createPreviewUrl,
        revokePreviewUrl,
        ...(native
          ? {
              attachFromGrant: (grantId: string) => {
                const id = connectionRef.current;
                if (!id) return Promise.reject(new Error(uiText("app.errors.runtimeNotConnected")));
                return attachChatFileFromGrant(id, grantId, chatStore.sessionScopeFor("attach"));
              }
            }
          : {})
      }),
    [chatStore, native]
  );
  useEffect(() => () => controller.dispose(), [controller]);
  const attachments = useSyncExternalStore(controller.subscribe, controller.getSnapshot);

  // Drafts belong to the session they were made in.
  const sessionRef = useRef(focusedSessionId);
  const handoff = useRef(false);
  // Uploads of a failed start whose chat was not in front when it failed.
  const keptForChat = useRef(new Map<string, AttachmentDraft[]>());
  useEffect(() => {
    const previous = sessionRef.current;
    sessionRef.current = focusedSessionId;
    if (handoff.current) return;
    if (previous !== null && focusedSessionId !== null && previous !== focusedSessionId) {
      controller.clearAll();
    }
    if (focusedSessionId === null) return;
    const kept = keptForChat.current.get(focusedSessionId);
    keptForChat.current.delete(focusedSessionId);
    if (kept) controller.restore(kept);
  }, [controller, focusedSessionId]);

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

  const attachStaged = useCallback<AttachmentCommands["attachStaged"]>(
    async (items) => {
      const files = items.flatMap((item) => (item.file ? [item.file] : []));
      const grants = items.flatMap((item) => (item.grant ? [item.grant] : []));
      await Promise.all([controller.attachFiles(files), controller.attachGrants(grants)]);
      const failed = controller.getSnapshot().drafts.find((draft) => draft.status === "error");
      if (!failed) return null;
      controller.clearAll();
      return failed.error ?? uiText("app.errors.messageNotSent");
    },
    [controller]
  );

  const uploadedIds = useCallback(() => controller.readyIds(), [controller]);
  const returnFiles = useCallback<AttachmentCommands["returnFiles"]>(
    (sessionId, ids) => {
      if (sessionRef.current === sessionId) return;
      const taken = controller.take(ids);
      if (taken.length > 0) keptForChat.current.set(sessionId, taken);
    },
    [controller]
  );

  return {
    uploadedIds,
    returnFiles,
    attachments,
    attachmentActions,
    prepareSend,
    settleSend,
    attachStaged,
    holdAcrossSwitch
  };
}
