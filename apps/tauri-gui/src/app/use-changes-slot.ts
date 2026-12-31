/** Shows a chat's changes beside it: from the files-changed card, the uncommitted list or the composer's comments. */

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import {
  reviewChanges,
  showChangesScope,
  showUncommittedFile,
  useChangesScope,
  useUncommittedFocus,
  type ChangesReview
} from "../application/changes-review.js";
import { shellChangesClosed, shellChangesOpened } from "../application/shell-changes.js";

export interface ChangesSlot {
  review: (review: Omit<ChangesReview, "id">) => void;
  /** The uncommitted files, at `path`. */
  openUncommitted: (path: string) => void;
  openCommits: () => void;
  /** The column as it was. */
  show: () => void;
  close: () => void;
}

export function useChangesSlot(
  setShell: Dispatch<SetStateAction<AppShellState>>,
  chat: string | null
): ChangesSlot {
  const show = useCallback(
    () => setShell((prev) => shellChangesOpened(prev, chat)),
    [setShell, chat]
  );
  const review = useCallback(
    (next: Omit<ChangesReview, "id">) => {
      reviewChanges(chat, next);
      showChangesScope(chat, "answer");
      show();
    },
    [chat, show]
  );
  const openUncommitted = useCallback(
    (path: string) => {
      showUncommittedFile(chat, path);
      show();
    },
    [chat, show]
  );
  const openCommits = useCallback(() => {
    showChangesScope(chat, "commits");
    show();
  }, [chat, show]);
  const close = useCallback(() => setShell(shellChangesClosed), [setShell]);
  return { review, openUncommitted, openCommits, show, close };
}

/** The uncommitted file the open column stands at, for the list that marks its row. */
export function useShownUncommittedFile(chat: string | null, columnOpen: boolean): string | null {
  const scope = useChangesScope(chat);
  const focus = useUncommittedFocus(chat);
  return columnOpen && scope === "uncommitted" ? (focus?.path ?? null) : null;
}
