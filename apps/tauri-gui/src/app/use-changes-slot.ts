/** Shows a chat's reviewed changes beside it, from the files-changed card or the composer's comments. */

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { reviewChanges, type ChangesReview } from "../application/changes-review.js";
import { shellChangesClosed, shellChangesOpened } from "../application/shell-changes.js";

export interface ChangesSlot {
  review: (review: Omit<ChangesReview, "id">) => void;
  /** The last review again. */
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
      show();
    },
    [chat, show]
  );
  const close = useCallback(() => setShell(shellChangesClosed), [setShell]);
  return { review, show, close };
}
