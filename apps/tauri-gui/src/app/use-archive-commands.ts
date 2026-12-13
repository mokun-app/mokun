/**
 * The Archive page's IO (chat destination): the runtime's archived chats of
 * every project (`searchEverything`, scope "archived"), listed when the page
 * opens and again whenever the session list changes (restoring or deleting a
 * chat of the served project moves it); Restore / Delete over one or several
 * chats; opening a chat through the palette's routing (`openChatHit`). Returns
 * the page's props, so `use-destination-surface.tsx` only renders it.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { ChatProjectSummary, SessionSummary } from "../application/session-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { ArchivePageProps } from "../features/sessions/ArchivePage.js";
import {
  ARCHIVE_QUERY,
  chatId,
  readArchivedChats
} from "../features/sessions/archive-page-model.js";
import type { SearchHit } from "../features/search/search-palette-model.js";
import { uiText } from "../i18n/ui-text.js";
import { openChatHit, type OpenChatContext } from "./open-chat-hit.js";

export interface ArchiveCommandsInput {
  chatStore: ChatStore;
  view: ShellChatView;
  /** Only while the page is on screen does it list. */
  active: boolean;
  /** The served session list; a new identity re-lists the archive. */
  sessions: readonly SessionSummary[];
  setSessionArchived: (id: string, archived: boolean) => Promise<boolean>;
  deleteSession: (id: string) => Promise<void>;
  /** The archived chat projects and what the page does with them. */
  archivedProjects: readonly ChatProjectSummary[];
  restoreProject: (project: ChatProjectSummary) => Promise<void>;
  deleteProject: (project: ChatProjectSummary) => Promise<void>;
  /** The palette's chat routing, read at call time. */
  openContext: () => OpenChatContext;
  /** Opens the palette on the archive scope. */
  searchArchive: () => void;
  shortcutLabel: string;
}

export type ArchiveCommands = Omit<ArchivePageProps, "mode">;

export function useArchiveCommands(input: ArchiveCommandsInput): ArchiveCommands {
  const { chatStore, view, active, sessions } = input;
  const [chats, setChats] = useState<SearchHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = view.connection === "ready";
  const request = useRef(0);
  const latest = useRef(input);
  latest.current = input;

  const load = useCallback(async (): Promise<void> => {
    const id = ++request.current;
    setLoading(true);
    const outcome = await chatStore.executeRaw("searchEverything", { ...ARCHIVE_QUERY });
    if (id !== request.current) return;
    setLoading(false);
    const read = outcome.kind === "ok" ? readArchivedChats(outcome.result) : null;
    if (read) {
      setChats(read);
      setError(null);
    } else {
      setError(outcome.kind === "ok" ? uiText("archive.loadFailed") : outcome.message);
    }
  }, [chatStore]);

  useEffect(() => {
    if (!active || !ready) return;
    void load();
    return () => {
      request.current += 1;
    };
  }, [active, ready, sessions, load]);

  const restore = useCallback(
    async (hits: readonly SearchHit[]): Promise<void> => {
      await Promise.all(hits.map((hit) => latest.current.setSessionArchived(chatId(hit), false)));
      await load();
    },
    [load]
  );
  const remove = useCallback(
    async (hits: readonly SearchHit[]): Promise<void> => {
      for (const hit of hits) await latest.current.deleteSession(chatId(hit));
      await load();
    },
    [load]
  );
  const open = useCallback(
    (hit: SearchHit): void => openChatHit(latest.current.openContext(), hit),
    []
  );

  return {
    chats,
    loading,
    error,
    shortcutLabel: input.shortcutLabel,
    onRetry: () => void load(),
    onOpen: open,
    onRestore: restore,
    onDelete: remove,
    onSearch: input.searchArchive,
    projects: {
      items: input.archivedProjects,
      onRestore: async (project) => {
        try {
          await latest.current.restoreProject(project);
          return null;
        } catch (error) {
          return unknownErrorMessage(error);
        }
      },
      onDelete: (project) => latest.current.deleteProject(project)
    }
  };
}
