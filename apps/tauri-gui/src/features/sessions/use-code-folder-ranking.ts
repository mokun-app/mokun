/**
 * The Code tree's pin and place state: read once, written through on every change
 * (`application/code-folder-order.ts`).
 */

import { useCallback, useState } from "react";
import {
  persistCodeFolderRanking,
  type CodeFolderRanking,
  readCodeFolderRanking,
  withFolderOrder,
  withFolderPinned
} from "../../application/code-folder-order.js";

export interface CodeFolderRankingControls {
  ranking: CodeFolderRanking;
  setPinned: (id: string, pinned: boolean) => void;
  setOrder: (ids: readonly string[]) => void;
}

export function useCodeFolderRanking(): CodeFolderRankingControls {
  const [ranking, setRanking] = useState<CodeFolderRanking>(() => readCodeFolderRanking());
  const change = useCallback((update: (current: CodeFolderRanking) => CodeFolderRanking): void => {
    setRanking((current) => {
      const next = update(current);
      if (next !== current) persistCodeFolderRanking(next);
      return next;
    });
  }, []);
  const setPinned = useCallback(
    (id: string, pinned: boolean) => change((current) => withFolderPinned(current, id, pinned)),
    [change]
  );
  const setOrder = useCallback(
    (ids: readonly string[]) => change((current) => withFolderOrder(current, ids)),
    [change]
  );
  return { ranking, setPinned, setOrder };
}
