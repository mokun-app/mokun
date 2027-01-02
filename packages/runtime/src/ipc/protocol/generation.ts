import type { AttachParams, AttachResult } from "./wire-types.js";

export interface IpcGenerationMethods {
  // Generation
  sendMessage: {
    params: {
      text: string;
      /**
       * Client-minted id of this user send (UUID), reused on retries: a
       * repeated id answers with the first admission (`duplicate: true`)
       * instead of sending twice. Optional for older clients.
       */
      clientMessageId?: string;
      /** Attachment ids (kind-agnostic). */
      attachments?: string[];
      chatMcpServers?: string[];
      commandHint?: unknown;
      goal?: boolean;
      /** Comments on lines of a change (`ipc/processors/code-comments.ts`): written below `text`, which may be empty. */
      codeComments?: Array<{
        path: string;
        line: number;
        kind?: "added" | "removed" | "context";
        code?: string;
        text: string;
      }>;
    };
    result: {
      success: boolean;
      queued?: boolean;
      reason?: string;
      code?: string;
      /** Attachment ids the runtime no longer knows (`code: "attachment_missing"`). */
      missing?: string[];
      /** This `clientMessageId` was already admitted — nothing was sent again. */
      duplicate?: boolean;
    };
  };
  /** Remove one queued follow-up by id, or all of them when `id` is omitted; a blank or non-string id is refused. */
  clearComposerQueue: {
    params: { id?: string } | undefined;
    result: { success: boolean; reason?: string };
  };
  /**
   * Edit one queued follow-up (default: the first) in place. With `editing` only its mark
   * changes: while true, a run that ends does not send it, and the queue waits behind it. A new
   * `text` lifts the mark as well.
   */
  updateComposerQueue: {
    params: { text?: string; id?: string; editing?: boolean };
    result: { success: boolean; cleared?: boolean; reason?: string };
  };
  /**
   * Steer: the running agent reads this queued item at its next turn boundary
   * (THIS item is sent right away when nothing is generating). Plain text only
   * — each item carries the runtime-owned `steerable` flag; refusal reasons:
   * `not_found`, `attachments_after_run`, `command_after_run`,
   * `goal_after_run`, `mcp_servers_after_run`, `untrusted_input_after_run`.
   */
  steerComposerQueue: {
    params: { id: string };
    result: { success: boolean; reason?: string };
  };
  /** Session approval mode: ask | accept-edits | full-auto | plan. */
  setApprovalMode: {
    params: { mode: string };
    result: { success: boolean; reason?: string };
  };
  /**
   * Refuses with `changedFiles` when the rewind would overwrite files something
   * else wrote after this chat, until `onChanged` says what happens to them.
   * Answers with the rewound message's text as `draft`, to change and send again.
   */
  rewindTo: { params: { runId?: string; onChanged?: "overwrite" | "keep" }; result: unknown };
  /**
   * The files `rewindTo` would put back, those of them a commit changed since, and whether the
   * user could undo that.
   */
  previewRewind: {
    params: { runId: string };
    result: { files: string[]; committed: string[]; undoable: boolean };
  };
  /**
   * Takes the last `rewindTo` back, files and conversation, until the next message.
   * Refuses with `changedFiles` when something wrote them after it.
   */
  undoRewind: {
    params: { onChanged?: "overwrite" } | undefined;
    result: {
      success: boolean;
      reason?: string;
      changedFiles?: string[];
      filesRestored?: number;
      /** Files that could not be put back, each with its reason. */
      errors?: string[];
      /** The message that is in the chat again: a composer that still holds exactly this lets it go. */
      draft?: string;
    };
  };
  /** Undoes one file of a run; `redo` puts an undone one back, addressed by the same path. */
  revertCheckpointFile: {
    params: { runId?: string; path?: string; onChanged?: "overwrite"; redo?: boolean };
    result: {
      success: boolean;
      reason?: string;
      /** The refusal's files: something else wrote them after this chat. */
      changedFiles?: string[];
      outcome?: "restored" | "deleted";
      path?: string;
      /** Every path the undo touched — a move or a directory row is undone as a unit. */
      paths?: string[];
      remainingFiles?: number;
      /** The change just undone can be put back with `redo`. */
      redoable?: boolean;
    };
  };
  /**
   * The files of a run whose change is no longer on disk: `paths` were undone and can be put
   * back, as their undo named them; `discarded` hold a state from before the run without it,
   * and of those git's stash keeps the change of the `stashed`.
   */
  undoneCheckpointFiles: {
    params: { runId: string };
    result: { paths: string[]; discarded: string[]; stashed: string[] };
  };
  regenerateResponse: {
    params: { userMessageId: string; assistantMessageId: string };
    result: { success: boolean; reason?: string };
  };
  editUserMessage: {
    params: {
      messageId: string;
      text: string;
      attachments?: string[];
      chatMcpServers?: string[];
      commandHint?: unknown;
      keepOriginalAttachments?: boolean;
      goal?: boolean;
      /** Also restore the files to before the edited message, as `rewindTo` does. */
      restoreFiles?: boolean;
      onChanged?: "overwrite" | "keep";
    };
    /** `changedFiles` as in `rewindTo`; nothing was restored or sent. */
    result: { success: boolean; reason?: string; changedFiles?: string[] };
  };
  /** `workspaceRoot`: rebuild only that chat project's summary (else every project this runtime serves). */
  refreshWorkspaceSummary: {
    params: { workspaceRoot?: string } | undefined;
    result: { success: boolean; reason?: string };
  };
  cancel: { params: undefined; result: { success: boolean } };
  resume: { params: undefined; result: { success: boolean; reason?: string } };
  clearMessages: { params: undefined; result: { success: boolean } };
  // Attachments — either a Mac-local `path` (desktop GUI) or inline base64
  // `data` + `filename` (remote / webview clients). The runtime classifies by
  // content.
  attach: { params: AttachParams; result: AttachResult };
  detach: { params: { id: string }; result: { success: boolean } };
  // User interaction
  resolvePermission: {
    params: {
      allowed: boolean;
      /** The ask's `toolCallId` (the first call when one answer covers several). */
      toolCallId?: string;
      /** The offered scopes an allow may remember (`presentation.alwaysOptions`). */
      rememberPathPrefix?: string;
      rememberRule?: string;
      /** `accept-edits`: switch this chat to it, when the ask offered a `mode` option. */
      rememberMode?: "accept-edits";
    };
    /** `error: "stale_ask"`: `toolCallId` names an ask that is no longer the pending one. */
    result: { success: boolean; reason?: string; error?: "stale_ask" };
  };
  resolvePlanApproval: {
    /**
     * The structured plan-approval card answer. `approve` leaves plan mode and
     * admits the proceed turn; `request_changes` stays in plan mode and sends
     * `feedback` as the next user turn. `messageId` names the marked plan
     * turn; optional for older clients (the last marked row answers).
     * `leaveOut` names the `planSteps` an approval leaves out.
     */
    params: {
      messageId?: string;
      decision: "approve" | "request_changes";
      feedback?: string;
      leaveOut?: string[];
    };
    result: { success: boolean; reason?: string; queued?: boolean };
  };
  resolveUserInput: {
    /**
     * `id` = the `pendingUserInput.id` being answered. Optional for older
     * clients; when present, a mismatch with the visible question is rejected
     * (`reason: "stale user input"`) instead of answering the wrong question.
     */
    params: {
      id?: string;
      answer?: string;
      optionId?: string;
      /** Multi-select choice: every ticked option, in option order. */
      optionIds?: string[];
      /** Text typed next to ticked options (`answer` carries the full composition). */
      customText?: string;
      cancelled?: boolean;
      /** Show the previous step (no answer is recorded); its earlier answer rides as `answered`. */
      back?: boolean;
      /**
       * After recording the answer: `next` shows the following step, `submit` sends every step's
       * answer (refused while a step is unanswered, which is then shown). Absent: the last step's
       * answer settles the question, as for clients that answer each step as it is shown.
       */
      then?: "next" | "submit";
      /**
       * The step this answer is for (`pendingUserInput.stepIndex`). When the question has moved on,
       * or is gone, the answer is refused (`error: "stale_ask"`) instead of landing on another step.
       * Absent: the answer goes to the current step.
       */
      stepIndex?: number;
    };
    result: { success: boolean; reason?: string; error?: string };
  };
  /**
   * The user answered an inline widget (`agent/inline-widget-reply.ts`): exactly
   * one of `item` (an item's `reply`) or `reply` (a follow-up button), by index.
   * The runtime sends the stored text as the user's message (queued while a run
   * is busy) and records `inlineWidget.chosen`; a widget answers once.
   */
  chooseInlineWidgetReply: {
    params: { messageId: string; item?: number; reply?: number };
    result: { success: boolean; queued?: boolean; reason?: string };
  };
}
