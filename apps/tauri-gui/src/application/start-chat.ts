/**
 * Starting a chat from a screen that has none (a project's home, the Code
 * start view). What was typed, picked and staged there is held in a
 * `StartRequest` and applied to the new chat in one order: create and focus
 * the chat, set the model and thinking pick (the runtime applies those to the
 * focused chat, so they cannot be set earlier), upload the staged files into
 * it, send the first message with their ids. A step that fails ends the start,
 * and the model pick and the message name the new chat, not the focused one.
 * Once the chat exists, a failure hands the message to its composer: the text as
 * the chat's draft, the files as its pending attachments, and for a send that got
 * no answer the note that it may have arrived. Before that, the start screen
 * keeps it, or the composer in front gets it when no screen does.
 */

import type { ComposerCommandView } from "../domain/composer-commands.js";
import type { CreatedSession, WorktreePick } from "../domain/session-worktree.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { setWorktreePick } from "./worktree-picks.js";
import type { NativeAttachmentGrant } from "./attachment-controller.js";

/** A file picked on a start screen: its bytes (browser) or its native grant, uploaded once a chat exists. */
export interface StagedAttachment {
  id: string;
  label: string;
  file?: File;
  grant?: NativeAttachmentGrant;
}

/** Only what the user changed on the start screen; absent means the app's current setting stays. */
export interface StartChoice {
  model?: { id: string; provider?: string | undefined };
  thinking?: string;
}

export interface StartSendOptions {
  commandHint?: ComposerCommandView;
  chatMcpServers?: string[];
}

export interface StartRequest {
  text: string;
  options?: StartSendOptions | undefined;
  choice?: StartChoice | undefined;
  /** The new chat gets a git worktree of its own; nothing is sent when it cannot. */
  worktree?: WorktreePick | undefined;
  staged: StagedAttachment[];
  /** The screen it was typed on is gone, so a failure before the chat exists has to hand it back. */
  returnToDraft?: boolean;
}

export interface StartChatPort {
  /** Resolves to the new chat, with why its worktree is missing; rejects when no chat was created. */
  createSession: (worktree: WorktreePick | undefined) => Promise<CreatedSession>;
  /** Rejects when the runtime did not take the model. */
  selectModel: (model: string, provider: string | undefined, sessionId: string) => Promise<void>;
  setThinkingMode: (mode: string) => Promise<void>;
  /**
   * Uploads into that chat while it is in front (null: the focused one), else holds the files
   * for it. Answers the ids admitted by this call, or why it failed.
   */
  attachStaged: (
    items: readonly StagedAttachment[],
    sessionId: string | null
  ) => Promise<{ failure: string | null; ids: string[] }>;
  send: (
    text: string,
    options: StartSendOptions | undefined,
    sessionId: string
  ) => Promise<{ ok: boolean; reason?: string | undefined; unknown?: boolean | undefined }>;
  /** Puts an unsent text into that chat's composer; null when no chat was created. */
  returnText: (sessionId: string | null, text: string) => void;
  /** `returnText` for a send that got no answer. */
  returnUnconfirmed: (sessionId: string, text: string, attachmentIds: readonly string[]) => void;
  /** Keeps those uploads for that chat when another one is in front by now. */
  returnFiles: (sessionId: string, attachmentIds: readonly string[]) => void;
  /** Says why a message that went back to its chat was not sent. */
  report: (reason: string) => void;
  /** Keeps staged uploads alive across the focus switch the new chat causes. */
  hold: <T>(run: () => Promise<T>) => Promise<T>;
}

interface StartProgress {
  sessionId: string | null;
  uploaded: boolean;
  attachmentIds: string[];
  /** The send got no answer. */
  unanswered: boolean;
}

async function deliver(
  port: StartChatPort,
  request: StartRequest,
  progress: StartProgress
): Promise<void> {
  const { sessionId, worktreeError } = await port.createSession(request.worktree);
  progress.sessionId = sessionId;
  const { choice } = request;
  if (choice?.model) await port.selectModel(choice.model.id, choice.model.provider, sessionId);
  if (choice?.thinking) await port.setThinkingMode(choice.thinking);
  // The message was meant for a worktree: it never runs in the project folder instead.
  if (worktreeError) {
    setWorktreePick(sessionId, request.worktree ?? null);
    throw new Error(uiText("sessions.worktree.createdWithout", { error: worktreeError }));
  }
  if (request.staged.length > 0) {
    // Uploaded, or held for the chat: either way the hand-back does not upload again.
    progress.uploaded = true;
    const { failure, ids } = await port.attachStaged(request.staged, sessionId);
    if (failure) throw new Error(failure);
    progress.attachmentIds = ids;
  }
  const sent = await port.send(request.text, request.options, sessionId);
  if (sent.ok) return;
  progress.unanswered = sent.unknown === true;
  throw new Error(sent.reason ?? uiText("app.domain.chat.sendRejected"));
}

/** The message goes back to the composer of the chat in front or the one just made. */
async function handBack(
  port: StartChatPort,
  request: StartRequest,
  progress: StartProgress
): Promise<void> {
  const { sessionId } = progress;
  let { attachmentIds } = progress;
  if (sessionId !== null && progress.unanswered) {
    port.returnUnconfirmed(sessionId, request.text, attachmentIds);
  } else port.returnText(sessionId, request.text);
  if (!progress.uploaded && request.staged.length > 0) {
    const late = await port.attachStaged(request.staged, sessionId).catch(() => null);
    attachmentIds = late?.ids ?? [];
  }
  if (sessionId !== null) port.returnFiles(sessionId, attachmentIds);
}

/**
 * Rejects with the reason when no chat was made. A chat that was made holds the message
 * whatever happens next, so a second send goes to it and never to a second chat.
 */
export function runStart(port: StartChatPort, request: StartRequest): Promise<void> {
  return port.hold(async () => {
    const progress: StartProgress = {
      sessionId: null,
      uploaded: false,
      attachmentIds: [],
      unanswered: false
    };
    try {
      await deliver(port, request, progress);
    } catch (cause) {
      if (progress.sessionId !== null || request.returnToDraft) {
        await handBack(port, request, progress);
      }
      if (progress.sessionId === null) throw cause;
      // The composer's own line says it for a send without an answer.
      if (!progress.unanswered) port.report(unknownErrorMessage(cause));
    }
  });
}
