/**
 * Transcript commands: sending (with the composer's attachments), export,
 * regenerate / edit / rewind / retry, checkpoint reverts and the heavy
 * message / turn bodies fetched on demand.
 */

import { useCallback, useRef, useEffect, useSyncExternalStore } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { CommandOutcome } from "../application/command-outcome.js";
import {
  confirmArrival,
  subscribeUnconfirmed,
  unconfirmedDraft,
  unconfirmedSnapshot
} from "../application/composer-drafts.js";
import { uiText } from "../i18n/ui-text.js";
import { readComposerCommands, type ComposerCommandView } from "../domain/composer-commands.js";
import { isRecord } from "../domain/is-record.js";
import { readTurnPresentation, type TurnPresentationView } from "../domain/presentation.js";
import type { ComposerSendResult } from "../features/chat/Composer.js";
import {
  exportSessionCommand,
  type ExportFormat,
  type ExportSessionResult
} from "./export-session-command.js";
import { showToast } from "../application/toast-store.js";
import { writeRichClipboard } from "../features/chat/rich-copy.js";
import { toastReason } from "./command-toast.js";
import type { useAttachmentCommands } from "./use-attachment-commands.js";

type AttachmentSendPort = Pick<
  ReturnType<typeof useAttachmentCommands>,
  "prepareSend" | "settleSend"
>;

/** The heavy bodies of one message (`fetchMessageDetails`). */
export interface MessageDetailsBody {
  text: string | null;
  diff: string | null;
  /** A multi-file write's diff taken apart per file. */
  fileDiffs: ReadonlyArray<{ path: string; diff: string }> | null;
  output: string | null;
  failure: string | null;
}

function readFileDiffs(raw: unknown): MessageDetailsBody["fileDiffs"] {
  if (!Array.isArray(raw)) return null;
  const sections = raw.flatMap((entry) =>
    isRecord(entry) && typeof entry.path === "string" && typeof entry.diff === "string"
      ? [{ path: entry.path, diff: entry.diff }]
      : []
  );
  return sections.length > 0 ? sections : null;
}

function readMessageDetailsBody(raw: unknown): MessageDetailsBody | null {
  if (!isRecord(raw) || !isRecord(raw.message)) return null;
  const { text, diff, fileDiffs, output, failure } = raw.message;
  return {
    text: typeof text === "string" ? text : null,
    diff: typeof diff === "string" ? diff : null,
    fileDiffs: readFileDiffs(fileDiffs),
    output: typeof output === "string" ? output : null,
    failure: typeof failure === "string" ? failure : null
  };
}

/** The reason a refused command gives (or `fallback`), null when it was taken. */
async function refusalOf(
  outcome: Promise<CommandOutcome>,
  fallback: string
): Promise<string | null> {
  const settled = await outcome;
  return settled.kind === "done" ? null : settled.reason || fallback;
}

interface SendOptions {
  commandHint?: ComposerCommandView;
  chatMcpServers?: string[];
}

/** The slash hint and the non-empty session MCP pins that ride along with a send. */
function sendExtras(options: SendOptions | undefined): SendOptions {
  const extras: SendOptions = {};
  if (options?.commandHint) extras.commandHint = options.commandHint;
  if (options?.chatMcpServers && options.chatMcpServers.length > 0)
    extras.chatMcpServers = options.chatMcpServers;
  return extras;
}

/** The composer's send: its admitted attachments ride along, to `sessionId` or the focused chat. */
async function sendWithAttachments(
  chatStore: ChatStore,
  { prepareSend, settleSend }: AttachmentSendPort,
  text: string,
  options: SendOptions | undefined,
  sessionId: string | undefined
): Promise<ComposerSendResult> {
  // Never send past an in-flight upload: it would be silently dropped.
  const prepared = await prepareSend();
  if (!prepared.ok) return { ok: false, queued: false, reason: prepared.reason };
  const ids = prepared.ids;
  const result = await chatStore.sendMessage(text, {
    ...sendExtras(options),
    ...(ids.length > 0 ? { attachments: ids } : {}),
    ...(sessionId ? { sessionId } : {})
  });
  settleSend(ids, result);
  return result;
}

/**
 * The chat that got no answer for a message shows one of the user's after all: the returned draft
 * and its chips leave the composer.
 */
function useArrivalCheck(view: ShellChatView, settleSend: AttachmentSendPort["settleSend"]): void {
  const revision = useSyncExternalStore(subscribeUnconfirmed, unconfirmedSnapshot);
  const session = view.focusedSessionId;
  const { messages, sessionId } = view.stream;
  useEffect(() => {
    if (session === null || sessionId !== session || !unconfirmedDraft(session)) return;
    const shown = messages.some(
      (message) => message.role === "user" && message.audience !== "control"
    );
    if (!shown) return;
    const ids = confirmArrival(session);
    if (ids.length > 0) settleSend(ids, { ok: true, queued: false });
  }, [revision, session, sessionId, messages, settleSend]);
}

export function useTranscriptCommands(
  chatStore: ChatStore,
  view: ShellChatView,
  { prepareSend, settleSend }: AttachmentSendPort
) {
  useArrivalCheck(view, settleSend);
  const sendDirect = useCallback(
    (text: string, options?: SendOptions): Promise<ComposerSendResult> =>
      chatStore.sendMessage(text, sendExtras(options)),
    [chatStore]
  );

  const sendMessage = useCallback(
    (text: string, options?: SendOptions, sessionId?: string) =>
      sendWithAttachments(chatStore, { prepareSend, settleSend }, text, options, sessionId),
    [chatStore, prepareSend, settleSend]
  );

  const loadComposerCommands = useCallback(async (): Promise<ComposerCommandView[]> => {
    const outcome = await chatStore.executeRaw("listComposerCommands", undefined);
    return outcome.kind === "ok" ? readComposerCommands(outcome.result) : [];
  }, [chatStore]);

  const exportSession = useCallback(
    (format: ExportFormat): Promise<ExportSessionResult> =>
      exportSessionCommand(chatStore, view.stream.messages, format),
    [chatStore, view.stream.messages]
  );

  const regenerateResponse = useCallback(
    (userMessageId: string, assistantMessageId: string): Promise<string | null> =>
      refusalOf(
        chatStore.command("regenerateResponse", { userMessageId, assistantMessageId }),
        uiText("chat.actions.regenerateFailed")
      ),
    [chatStore]
  );

  const editUserMessage = useCallback(
    (messageId: string, text: string): Promise<string | null> =>
      refusalOf(
        chatStore.command("editUserMessage", {
          messageId,
          text,
          keepOriginalAttachments: true
        }),
        uiText("chat.user.editFailed")
      ),
    [chatStore]
  );

  // One restore at a time: a second click while the first is in flight would
  // restart a restore the runtime is already performing.
  const rewindBusy = useRef(false);
  const rewindTo = useCallback(
    async (runId: string): Promise<void> => {
      if (rewindBusy.current) return;
      rewindBusy.current = true;
      try {
        const outcome = await chatStore.command("rewindTo", { runId });
        if (outcome.kind === "refused") toastReason(outcome);
      } finally {
        rewindBusy.current = false;
      }
    },
    [chatStore]
  );

  const revertCheckpointFile = useCallback(
    async (runId: string, path: string): Promise<boolean> => {
      const outcome = await chatStore.executeRaw("revertCheckpointFile", { runId, path });
      return outcome.kind === "ok" && isRecord(outcome.result) && outcome.result.success === true;
    },
    [chatStore]
  );

  /** Heavy message body for Files Changed Review (Swift `fetchMessageDetails`). */
  const fetchMessageDetailsBody = useCallback(
    async (messageId: string): Promise<MessageDetailsBody | null> => {
      const sessionId = view.focusedSessionId;
      if (!sessionId) return null;
      const raw = await chatStore.fetchMessageDetails(
        sessionId,
        messageId,
        async (method, params) => {
          const outcome = await chatStore.executeRaw(method, params);
          if (outcome.kind !== "ok") return { ok: false as const, error: "failed" };
          return { ok: true as const, result: outcome.result };
        }
      );
      return readMessageDetailsBody(raw);
    },
    [chatStore, view.focusedSessionId]
  );

  /** Heavy turn body, requested only when the user expands deferred thinking. */
  const fetchTurnDetails = useCallback(
    async (turnId: string): Promise<TurnPresentationView | null> => {
      const sessionId = view.focusedSessionId;
      if (!sessionId) return null;
      const raw = await chatStore.fetchTurnDetails(sessionId, turnId, async (method, params) => {
        const outcome = await chatStore.executeRaw(method, params);
        if (outcome.kind !== "ok") return { ok: false as const, error: "failed" };
        return { ok: true as const, result: outcome.result };
      });
      if (!isRecord(raw) || !isRecord(raw.turn)) return null;
      return readTurnPresentation(raw.turn.turnPresentation);
    },
    [chatStore, view.focusedSessionId]
  );

  // A refused or missing clipboard is said, never swallowed.
  const copyWith = useCallback((write: () => Promise<void>): void => {
    write().catch(() => showToast(uiText("chat.actions.copyFailed"), { isError: true }));
  }, []);
  const copyText = useCallback(
    (text: string): void => copyWith(() => navigator.clipboard.writeText(text)),
    [copyWith]
  );
  /** An answer: HTML for Word / Outlook / Teams, the markdown as the plain fallback. */
  const copyRich = useCallback(
    (markdown: string): void => copyWith(() => writeRichClipboard(markdown)),
    [copyWith]
  );

  return {
    sendMessage,
    sendDirect,
    loadComposerCommands,
    exportSession,
    regenerateResponse,
    editUserMessage,
    rewindTo,
    revertCheckpointFile,
    fetchMessageDetailsBody,
    fetchTurnDetails,
    copyText,
    copyRich
  };
}
