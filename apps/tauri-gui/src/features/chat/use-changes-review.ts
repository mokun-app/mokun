/** One turn's review: its diffs (loaded on open), undoing and redoing a file, opening it (Swift `DiffApplyViewModel`). */

import { useEffect, useState } from "react";
import {
  fileUndone,
  useDiscardedFiles,
  useStashedFiles,
  useUndoneFiles,
  type ChangesReview,
  type UndoneRunFiles
} from "../../application/changes-review.js";
import { useLoadUndoneFiles } from "./use-load-undone-files.js";
import {
  hydratedDiffsOf,
  relativePathForEditor,
  type HydrationDetails
} from "../../application/diff-apply-plane.js";
import type { TurnFilesChangedFileView } from "../../domain/presentation.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ChangesReviewActions {
  /** Undoes one file's change, or puts it back. Null: the user kept the file as it is. */
  revertFile: (runId: string, path: string, redo: boolean) => Promise<boolean | null>;
  undoneFiles: (runId: string) => Promise<UndoneRunFiles | null>;
  openInEditor: (relativePath: string) => void;
  workspaceRoot: string | null;
  /** Loads deferred tool bodies for the hunks (Swift `fetchMessageDetails`). */
  fetchMessageDetails: (messageId: string) => Promise<HydrationDetails | null>;
  /** What one checkpoint run changed in a file, as a diff; null when it kept no earlier state. */
  runDiff: (runId: string, path: string) => Promise<string | null>;
}

function useHydratedDiffs(
  review: ChangesReview,
  { fetchMessageDetails, runDiff }: ChangesReviewActions
): { diffs: Readonly<Record<string, string>>; hydrating: boolean } {
  const [diffs, setDiffs] = useState<Record<string, string>>({});
  const [hydrating, setHydrating] = useState(
    review.checkpointRunId !== null || review.hydrationSources.length > 0
  );
  useEffect(() => {
    let cancelled = false;
    const filePaths = review.files.map((file) => file.path);
    void (async () => {
      const next: Record<string, string> = {};
      for (const path of review.checkpointRunId ? filePaths : []) {
        const diff = await runDiff(review.checkpointRunId!, path);
        if (cancelled) return;
        if (diff) next[path] = diff;
      }
      // The write steps' own diffs, for a file the run kept no earlier state of.
      const told = new Set(Object.keys(next));
      const untold = filePaths.some((path) => !told.has(path));
      for (const source of untold ? review.hydrationSources : []) {
        const details = await fetchMessageDetails(source.messageId);
        if (cancelled) return;
        if (!details) continue;
        for (const { path, diff } of hydratedDiffsOf(details, source.pathHint, filePaths)) {
          if (told.has(path)) continue;
          next[path] = next[path] ? `${next[path]}\n\n${diff}` : diff;
        }
      }
      setDiffs(next);
      setHydrating(false);
    })();
    return () => {
      cancelled = true;
    };
    // A review never changes; a new one is a new panel.
  }, [review]);
  return { diffs, hydrating };
}

export function useChangesReview(review: ChangesReview, actions: ChangesReviewActions) {
  const runId = review.checkpointRunId;
  const undone = useUndoneFiles(runId);
  const discarded = useDiscardedFiles(runId);
  const stashed = useStashedFiles(runId);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { diffs, hydrating } = useHydratedDiffs(review, actions);

  useLoadUndoneFiles(runId, actions.undoneFiles);

  const move = async (file: TurnFilesChangedFileView, redo: boolean): Promise<void> => {
    if (!runId || pendingPath !== null) return;
    setPendingPath(file.path);
    setFailure(null);
    try {
      const ok = await actions.revertFile(runId, file.path, redo);
      if (ok) fileUndone(runId, file.path, !redo);
      else if (ok === false) {
        const name = file.displayName;
        setFailure(
          redo
            ? uiText("changesReview.redoFailed", { name })
            : uiText("chat.filesChanged.undoFailed", { name })
        );
      }
    } catch (error) {
      setFailure(unknownErrorMessage(error));
    } finally {
      setPendingPath(null);
    }
  };

  const open = (file: TurnFilesChangedFileView): void => {
    const relative = relativePathForEditor(file.path, actions.workspaceRoot);
    if (relative) actions.openInEditor(relative);
    else setFailure(uiText("chat.filesChanged.openFailed"));
  };

  return {
    undone,
    discarded,
    stashed,
    pendingPath,
    failure,
    diffs,
    hydrating,
    canMove: Boolean(runId),
    move,
    open
  };
}

export type ChangesReviewModel = ReturnType<typeof useChangesReview>;
