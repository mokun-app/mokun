/**
 * The uncommitted files (Code only — Chat never asks): loads the workspace's repository, probes it
 * once per workspace, polls silently while the Folder or Uncommitted-files slot is selected or a
 * view follows the list, and runs the discards, reloading after each. The runtime picks the repository itself,
 * so no request names a folder.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import { changesDiscarded } from "../application/changes-review.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { readGitStrip } from "../domain/git-strip.js";
import {
  gitChangesListed,
  gitChangesParams,
  gitCleared,
  gitUnanswered,
  gitWorkingCopySwapped,
  type InspectorState,
  type WorkspaceChanges
} from "../application/inspector-store.js";
import { toastReason } from "./command-toast.js";
import { pollWhileVisible } from "./poll-while-visible.js";

/** The strip's counts move with a commit: the list re-reads then, not at the next poll. */
function useStripReload(
  view: ShellChatView,
  shown: boolean,
  load: (options?: { silent?: boolean }) => Promise<void>
): void {
  const strip = readGitStrip(view.stream.scalars.gitStrip);
  const counts = strip
    ? `${strip.changedFiles} ${strip.additions} ${strip.deletions} ${strip.ahead}`
    : "";
  const seen = useRef(counts);
  useEffect(() => {
    if (seen.current === counts) return;
    seen.current = counts;
    if (shown) void load({ silent: true });
  }, [counts, shown, load]);
}

/** Who shows the list right now, besides the inspector's slots. */
function useFollowers(): {
  followed: boolean;
  ofProject: boolean;
  follow: WorkspaceChanges["follow"];
} {
  const [followers, setFollowers] = useState({ chat: 0, project: 0 });
  const follow = useCallback<WorkspaceChanges["follow"]>((scope = "chat") => {
    const add = (step: number) =>
      setFollowers((prev) => ({ ...prev, [scope]: prev[scope] + step }));
    add(1);
    return () => add(-1);
  }, []);
  const ofProject = followers.project > 0;
  return { followed: ofProject || followers.chat > 0, ofProject, follow };
}

function useDiscards(
  chatStore: ChatStore,
  chat: string | null,
  reload: () => Promise<void>
): Pick<WorkspaceChanges, "discardFile" | "discardHunk"> {
  const run = useCallback(
    async (method: string, params: Record<string, unknown>): Promise<void> => {
      const outcome = await chatStore.command(method, {
        ...params,
        ...(chat === null ? {} : { sessionId: chat })
      });
      if (outcome.kind === "refused") toastReason(outcome);
      else {
        changesDiscarded();
        await reload();
      }
    },
    [chatStore, chat, reload]
  );
  return {
    discardFile: (path, isUntracked) => void run("discardWorkspaceGitFile", { path, isUntracked }),
    discardHunk: (path, patchBody) => void run("discardWorkspaceGitHunk", { path, patchBody })
  };
}

export function useGitChanges(
  chatStore: ChatStore,
  view: ShellChatView,
  surface: MokunSurfaceMode,
  inspector: InspectorState,
  setInspector: Dispatch<SetStateAction<InspectorState>>
): WorkspaceChanges {
  const [gitLoading, setGitLoading] = useState(false);
  const ready = view.connection === "ready";
  const isCode = surface === "code";
  const { followed, ofProject, follow } = useFollowers();
  // The chat whose working copy the list shows: a worktree chat has its own.
  const chat = ofProject ? null : view.focusedSessionId;
  const shownChat = useRef(chat);
  shownChat.current = chat;
  const gitRevision = useRef(inspector.gitRevision);
  gitRevision.current = inspector.gitRevision;
  const loadGitChanges = useCallback(
    async (options?: { silent?: boolean }): Promise<void> => {
      if (!isCode) return;
      const silent = options?.silent === true;
      if (!silent) setGitLoading(true);
      try {
        const params = gitChangesParams(gitRevision.current, chat);
        const outcome = await chatStore.executeRaw("loadWorkspaceGitChanges", params);
        if (outcome.kind !== "ok" || shownChat.current !== chat) return;
        setInspector((prev) => gitChangesListed(prev, outcome.result));
      } catch (error) {
        // A surface switch tears the connection down while a silent probe is in flight.
        if (!silent) throw error;
      } finally {
        if (!silent) setGitLoading(false);
      }
    },
    [chatStore, chat, isCode, setInspector]
  );

  // Probe once per working copy; a swapped one drops the previous list first.
  const folderKey = view.stream.workspaceRoot;
  const probedFolder = useRef(folderKey);
  useEffect(() => {
    const sameFolder = probedFolder.current === folderKey;
    probedFolder.current = folderKey;
    gitRevision.current = null;
    setInspector(sameFolder && ready ? gitWorkingCopySwapped : gitCleared);
    if (!ready) return;
    void loadGitChanges({ silent: true });
  }, [ready, folderKey, loadGitChanges, setInspector]);

  // Load on open + silent 4s poll while somebody shows the list or the explorer's
  // git badges (not while hidden).
  const { activePanel } = inspector;
  const gitPanelShown =
    isCode &&
    (followed || activePanel === "changes" || activePanel === "folder" || activePanel === null);
  useEffect(() => {
    if (!gitPanelShown || !ready) return;
    // Opening the panel while a surface switch drops the connection is not an error to show.
    loadGitChanges().catch(() => {});
    return pollWhileVisible(() => void loadGitChanges({ silent: true }), 4_000);
  }, [gitPanelShown, ready, loadGitChanges]);

  useStripReload(view, gitPanelShown && ready, loadGitChanges);

  const discards = useDiscards(chatStore, chat, loadGitChanges);
  return {
    files: inspector.gitFiles,
    stashes: inspector.gitStashes,
    error: inspector.gitError,
    notRepo: inspector.gitRepo === false,
    loading: gitLoading || gitUnanswered(inspector),
    follow,
    reload: () => void loadGitChanges(),
    ...discards
  };
}
