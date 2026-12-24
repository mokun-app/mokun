/**
 * Code's own folder beside the window's folder (Swift `lastCodeWorkspacePath`):
 * every folder the window opens is adopted, Code remembers the ones it can run
 * in, and the Code tab from a Chat folder reopens that one or asks for one.
 */

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import {
  listRecentWorkspaces,
  openRecentWorkspace,
  prepareChatWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";
import {
  isCodeWorkspace,
  readCodeWorkspace,
  workspaceFromSelection,
  writeCodeWorkspace,
  writeWorkspace,
  type WorkspaceState
} from "../application/workspace-store.js";
import { requestComposerFocus } from "../features/shell/composer-focus.js";
import { transientMs } from "../ui/theme/tokens.js";
import { readPersistedDesignTab, readPersistedSurface } from "../application/app-shell-store.js";

function persistedOnCode(): boolean {
  return !readPersistedDesignTab() && readPersistedSurface() === "code";
}

/** A relaunch on Code never starts in the Chat Workspace. */
export function bootWorkspace(stored: WorkspaceState): WorkspaceState | null {
  return stored.chat && persistedOnCode() ? readCodeWorkspace() : stored;
}

export interface CodeWorkspace {
  /** True until a folder stored before the Chat Workspace was marked is told apart. */
  legacyPending: boolean;
  adopt: (next: WorkspaceState) => void;
  /** A folder the shell opens by root (sidebar, projects page, Continue in Code). */
  openWorkspace: (root: string, name: string, recentId?: string) => void;
  /** A chat project served in the Chat tab moves the window's folder only. */
  openChatWorkspace: (root: string, name: string) => void;
}

/** `fixedRoot`: the window was handed its folder (tests, captures) — nothing to migrate. */
export function useCodeWorkspace(
  native: boolean,
  workspace: WorkspaceState | null,
  setWorkspace: Dispatch<SetStateAction<WorkspaceState | null>>,
  fixedRoot: boolean
): CodeWorkspace {
  // A folder stored before the Chat Workspace was marked: it is the one
  // `prepareChatWorkspace` leases, told apart by that lease id.
  const [legacyPending, setLegacyPending] = useState(
    () =>
      native &&
      !fixedRoot &&
      workspace !== null &&
      workspace.chat === undefined &&
      !!workspace.recentId
  );
  useEffect(() => {
    if (!legacyPending || !workspace) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("chat workspace check timed out")),
        transientMs.toast
      );
    });
    void Promise.race([prepareChatWorkspace(), bound])
      .then((prepared) => {
        if (cancelled) return;
        // Answered once: a folder that is not the Chat Workspace is Code's, and is not asked again.
        const isChat = prepared.recentId === workspace.recentId;
        const checked: WorkspaceState = { ...workspace, chat: isChat };
        writeWorkspace(checked);
        if (!isChat) writeCodeWorkspace(checked);
        setWorkspace(isChat && persistedOnCode() ? readCodeWorkspace() : checked);
      })
      .catch(() => {
        // Without the answer the folder stays what it was stored as.
      })
      .finally(() => {
        clearTimeout(timer);
        if (!cancelled) setLegacyPending(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const adopt = useCallback(
    (next: WorkspaceState): void => {
      setWorkspace(next);
      writeWorkspace(next);
      if (isCodeWorkspace(next, native)) writeCodeWorkspace(next);
    },
    [native, setWorkspace]
  );

  const openWorkspace = useCallback(
    (root: string, name: string, recentId?: string): void => {
      adopt({ root, name, ...(recentId ? { recentId } : {}) });
      requestComposerFocus();
    },
    [adopt]
  );

  const openChatWorkspace = useCallback(
    (root: string, name: string): void => {
      const next: WorkspaceState = { root, name, chat: true };
      setWorkspace(next);
      writeWorkspace(next);
    },
    [setWorkspace]
  );

  return { legacyPending, adopt, openWorkspace, openChatWorkspace };
}

/**
 * The window came up in a folder that is gone (deleted, or its drive is not
 * connected), which no retry can open: Code asks for another one, Chat and
 * Design move to the Chat Workspace. Only a folder read from storage is marked
 * `chat: false`, so one opened since is never looked up in an older list.
 */
export function useGoneFolder(
  workspace: WorkspaceState | null,
  setWorkspace: Dispatch<SetStateAction<WorkspaceState | null>>,
  openStart: () => void
): void {
  const recentId = workspace?.chat === false ? workspace.recentId : undefined;
  useEffect(() => {
    if (!recentId) return;
    let cancelled = false;
    void (async () => {
      const listed = await listRecentWorkspaces();
      if (cancelled || listed.some((entry) => entry.id === recentId)) return;
      if (persistedOnCode()) {
        setWorkspace(null);
        openStart();
        return;
      }
      const prepared = await prepareChatWorkspace();
      if (!cancelled) setWorkspace({ ...workspaceFromSelection(prepared), chat: true });
    })().catch(() => {
      // Without the list the folder counts as there; connecting reports the rest.
    });
    return () => {
      cancelled = true;
    };
  }, [recentId, setWorkspace, openStart]);
}

/**
 * The Code tab from a window that is on the Chat Workspace (or a chat
 * project): its own folder comes back, else the start view asks for one — never
 * a dialog. False keeps the tab.
 */
export function useEnterCode(
  native: boolean,
  adopt: (next: WorkspaceState) => void,
  openStart: () => void
): () => Promise<boolean> {
  return useCallback(async (): Promise<boolean> => {
    const remembered = readCodeWorkspace();
    if (remembered?.recentId) {
      try {
        adopt(workspaceFromSelection(await openRecentWorkspace(remembered.recentId)));
        return true;
      } catch {
        // The folder is gone or its lease expired: the start view offers the others.
      }
    } else if (remembered && !native) {
      adopt(remembered);
      return true;
    }
    openStart();
    return false;
  }, [adopt, native, openStart]);
}
