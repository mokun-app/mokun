/**
 * The palette's "In files" tab: the runtime's search in the files' text, the one
 * the Folder panel uses, laid out as palette rows.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { useWorkspaceTextSearch } from "../features/inspector/ExplorerTextResults.js";
import { lineRows, type PaletteRow } from "../features/search/search-palette-rows.js";
import { chatFileIO } from "./workspace-file-io.js";

/**
 * Matching lines asked for.
 * @provenance contract — as many rows as another kind tab lists.
 */
const LINE_LIMIT = 50;

export interface PaletteLines {
  rows: PaletteRow[];
  searching: boolean;
  error: string | null;
  refresh: () => void;
}

export function usePaletteLines(
  chatStore: ChatStore,
  active: boolean,
  query: string
): PaletteLines {
  const asked = active ? query.trim() : "";
  const latest = useRef(asked);
  latest.current = asked;
  const [answered, setAnswered] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const searchText = useCallback(
    async (text: string) => {
      try {
        return await chatFileIO(chatStore, chatStore.getSnapshot().stream).searchText(
          text,
          LINE_LIMIT
        );
      } finally {
        if (latest.current === text) setAnswered(text);
      }
    },
    [chatStore]
  );
  const found = useWorkspaceTextSearch(asked, searchText, attempt);
  const rows = useMemo(() => (found && "files" in found ? lineRows(found) : []), [found]);
  const refresh = useCallback(() => setAttempt((count) => count + 1), []);
  return {
    rows,
    searching: asked !== "" && (found === null || answered !== asked),
    error: found && "error" in found ? found.error : null,
    refresh
  };
}
