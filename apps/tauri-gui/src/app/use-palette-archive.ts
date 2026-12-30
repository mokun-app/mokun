/** Archive and Restore from the palette's chat rows, with the Undo line under the list. */

import { useCallback, useState, type RefObject } from "react";
import type { ArchiveUndo } from "../features/sessions/ArchiveUndoLine.js";
import type { SearchHit } from "../features/search/search-palette-model.js";
import type { AppCommands } from "./use-app-commands.js";

export interface PaletteArchive {
  undo: ArchiveUndo | null;
  restore: (hit: SearchHit) => void;
  archive: (hit: SearchHit) => void;
  undoArchive: () => void;
  expireUndo: () => void;
}

export function usePaletteArchive(
  latest: RefObject<{ commands: Pick<AppCommands, "setSessionArchived"> }>,
  refresh: () => void
): PaletteArchive {
  const [undo, setUndo] = useState<ArchiveUndo | null>(null);
  // Archive / Restore change the listing the runtime snapshotted: ask again.
  const setArchived = useCallback(
    (id: string, archived: boolean, then: () => void): void => {
      void latest.current?.commands.setSessionArchived(id, archived).then((ok) => {
        if (!ok) return;
        then();
        refresh();
      });
    },
    [latest, refresh]
  );
  const restore = useCallback(
    (hit: SearchHit): void => setArchived(hit.sessionId ?? hit.id, false, () => {}),
    [setArchived]
  );
  const archive = useCallback(
    (hit: SearchHit): void => {
      const id = hit.sessionId ?? hit.id;
      setArchived(id, true, () => setUndo({ id, title: hit.title }));
    },
    [setArchived]
  );
  const undoArchive = useCallback((): void => {
    if (!undo) return;
    setArchived(undo.id, false, () => setUndo(null));
  }, [undo, setArchived]);
  const expireUndo = useCallback(() => setUndo(null), []);
  return { undo, restore, archive, undoArchive, expireUndo };
}
