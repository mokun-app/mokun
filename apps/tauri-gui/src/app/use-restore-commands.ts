/** Going back: the files as they were before a message, or one file of a turn. */

import { useCallback, useMemo, useRef } from "react";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { ChatStore } from "../application/chat-store.js";
import { handBackDraft, takeBackDraft } from "../application/composer-drafts.js";
import { commandOutcomeOf, type CommandOutcome } from "../application/command-outcome.js";
import type { UndoneRunFiles } from "../application/changes-review.js";
import { readStrings } from "../domain/agents.js";
import { isRecord } from "../domain/is-record.js";
import type { MessageActionHandlers } from "../features/chat/message-row-chrome.js";
import type { RewindPreview } from "../features/chat/rewind-question.js";
import { toastReason } from "./command-toast.js";
import type { AskAboutChangedFiles } from "./use-changed-files-prompt.js";

export interface RewindActions extends Required<
  Pick<MessageActionHandlers, "previewRewind" | "onUndoRewind">
> {
  onRewind: (runId: string) => Promise<void>;
}

const fileNames = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((file): file is string => typeof file === "string") : [];

/** The files a refused restore asks about; none for any other answer. */
function changedFilesOf(outcome: ExecuteOutcome): string[] {
  if (outcome.kind !== "ok" || !isRecord(outcome.result)) return [];
  const { success, changedFiles } = outcome.result;
  return success === false ? fileNames(changedFiles) : [];
}

type Restoring = (
  offerKeep: boolean,
  run: (onChanged: { onChanged?: "overwrite" | "keep" }) => Promise<ExecuteOutcome>
) => Promise<CommandOutcome | null>;

/** The chat rows' handlers for a restore and its way back. */
function useRewindActions(chatStore: ChatStore, restoring: Restoring): RewindActions {
  // One restore at a time: a second click while the first is in flight would
  // restart a restore the runtime is already performing.
  const rewindBusy = useRef(false);
  const rewindTo = useCallback(
    async (runId: string): Promise<void> => {
      if (rewindBusy.current) return;
      rewindBusy.current = true;
      const chat = chatStore.getSnapshot().focusedSessionId;
      try {
        const outcome = await restoring(true, (onChanged) =>
          chatStore.executeRaw("rewindTo", { runId, ...onChanged })
        );
        if (outcome?.kind === "refused") toastReason(outcome);
        const answer = outcome?.kind === "done" && isRecord(outcome.result) ? outcome.result : {};
        // The message the chat went back to waits in the composer, to change and send again.
        if (typeof answer.draft === "string") handBackDraft(chat, answer.draft);
      } finally {
        rewindBusy.current = false;
      }
    },
    [chatStore, restoring]
  );

  const previewRewind = useCallback(
    async (runId: string): Promise<RewindPreview | null> => {
      const outcome = await chatStore.executeRaw("previewRewind", { runId });
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) return null;
      const { files, committed, undoable } = outcome.result;
      if (!Array.isArray(files)) return null;
      return {
        files: fileNames(files),
        committed: fileNames(committed),
        undoable: undoable === true
      };
    },
    [chatStore]
  );

  const undoRewind = useCallback(async (): Promise<void> => {
    const chat = chatStore.getSnapshot().focusedSessionId;
    const outcome = await restoring(false, (onChanged) =>
      chatStore.executeRaw("undoRewind", onChanged)
    );
    if (outcome?.kind === "refused") toastReason(outcome);
    const answer = outcome?.kind === "done" && isRecord(outcome.result) ? outcome.result : {};
    if (typeof answer.draft === "string") takeBackDraft(chat, answer.draft);
  }, [chatStore, restoring]);

  return useMemo(
    () => ({
      onRewind: rewindTo,
      previewRewind,
      onUndoRewind: undoRewind
    }),
    [rewindTo, previewRewind, undoRewind]
  );
}

export function useRestoreCommands(
  chatStore: ChatStore,
  askAboutChangedFiles: AskAboutChangedFiles
) {
  /**
   * Runs a restore; one the runtime refuses over files something else changed
   * runs again with the user's answer. Null: the user cancelled.
   */
  const restoring = useCallback<Restoring>(
    async (offerKeep, run) => {
      const first = await run({});
      const files = changedFilesOf(first);
      if (files.length === 0) return commandOutcomeOf(first);
      const answer = await askAboutChangedFiles(files, offerKeep);
      return answer ? commandOutcomeOf(await run({ onChanged: answer })) : null;
    },
    [askAboutChangedFiles]
  );
  const rewindActions = useRewindActions(chatStore, restoring);

  const revertCheckpointFile = useCallback(
    async (runId: string, path: string, redo = false): Promise<boolean | null> => {
      const outcome = await restoring(false, (onChanged) =>
        chatStore.executeRaw("revertCheckpointFile", {
          runId,
          path,
          ...(redo ? { redo } : {}),
          ...onChanged
        })
      );
      if (!outcome) return null;
      return outcome.kind === "done" && isRecord(outcome.result) && outcome.result.success === true;
    },
    [chatStore, restoring]
  );

  /** The files of a run whose change is no longer on disk; null when the runtime did not say. */
  const undoneCheckpointFiles = useCallback(
    async (runId: string): Promise<UndoneRunFiles | null> => {
      const outcome = await chatStore.executeRaw("undoneCheckpointFiles", { runId });
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) return null;
      const { paths, discarded, stashed } = outcome.result;
      return {
        paths: readStrings(paths),
        discarded: readStrings(discarded),
        stashed: readStrings(stashed)
      };
    },
    [chatStore]
  );

  return { rewindActions, revertCheckpointFile, undoneCheckpointFiles };
}
