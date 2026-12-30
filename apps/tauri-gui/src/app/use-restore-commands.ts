/** Going back: the files as they were before a message, or one file of a turn. */

import { useCallback, useRef } from "react";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { ChatStore } from "../application/chat-store.js";
import { commandOutcomeOf, type CommandOutcome } from "../application/command-outcome.js";
import { isRecord } from "../domain/is-record.js";
import { toastReason } from "./command-toast.js";
import type { AskAboutChangedFiles } from "./use-changed-files-prompt.js";

/** The files a refused restore asks about; none for any other answer. */
function changedFilesOf(outcome: ExecuteOutcome): string[] {
  if (outcome.kind !== "ok" || !isRecord(outcome.result)) return [];
  const { success, changedFiles } = outcome.result;
  if (success !== false || !Array.isArray(changedFiles)) return [];
  return changedFiles.filter((file): file is string => typeof file === "string");
}

export function useRestoreCommands(
  chatStore: ChatStore,
  askAboutChangedFiles: AskAboutChangedFiles
) {
  // One restore at a time: a second click while the first is in flight would
  // restart a restore the runtime is already performing.
  const rewindBusy = useRef(false);
  /**
   * Runs a restore; one the runtime refuses over files something else changed
   * runs again with the user's answer. Null: the user cancelled.
   */
  const restoring = useCallback(
    async (
      offerKeep: boolean,
      run: (onChanged: { onChanged?: "overwrite" | "keep" }) => Promise<ExecuteOutcome>
    ): Promise<CommandOutcome | null> => {
      const first = await run({});
      const files = changedFilesOf(first);
      if (files.length === 0) return commandOutcomeOf(first);
      const answer = await askAboutChangedFiles(files, offerKeep);
      return answer ? commandOutcomeOf(await run({ onChanged: answer })) : null;
    },
    [askAboutChangedFiles]
  );
  const rewindTo = useCallback(
    async (runId: string): Promise<void> => {
      if (rewindBusy.current) return;
      rewindBusy.current = true;
      try {
        const outcome = await restoring(true, (onChanged) =>
          chatStore.executeRaw("rewindTo", { runId, ...onChanged })
        );
        if (outcome?.kind === "refused") toastReason(outcome);
      } finally {
        rewindBusy.current = false;
      }
    },
    [chatStore, restoring]
  );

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

  /** The files of a run the runtime still knows as undone. */
  const undoneCheckpointFiles = useCallback(
    async (runId: string): Promise<string[]> => {
      const outcome = await chatStore.executeRaw("undoneCheckpointFiles", { runId });
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) return [];
      const { paths } = outcome.result;
      return Array.isArray(paths) ? paths.filter((path) => typeof path === "string") : [];
    },
    [chatStore]
  );

  return { rewindTo, revertCheckpointFile, undoneCheckpointFiles };
}
