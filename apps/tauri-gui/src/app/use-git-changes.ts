/**
 * The Changes slot's git state (Code only — Chat has no Changes slot and never asks): loads the
 * workspace's repository, probes it once per workspace, polls silently while Changes or Folder is
 * on screen and runs the discards, reloading after each. The runtime picks the repository itself,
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
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { readGitStrip } from "../domain/git-strip.js";
import {
  gitChangesListed,
  gitChangesParams,
  gitCleared,
  type InspectorState
} from "../application/inspector-store.js";
import { toastReason } from "./command-toast.js";
import { pollWhileVisible } from "./poll-while-visible.js";

export interface GitChanges {
  /** Non-silent load in flight (Swift `isLoading` — not set by the 4s poll). */
  gitLoading: boolean;
  loadGitChanges: (options?: { silent?: boolean }) => Promise<void>;
  discardFile: (path: string, isUntracked: boolean) => Promise<void>;
  discardHunk: (path: string, patchBody: string) => Promise<void>;
}

/** The strip's counts move with a commit: the list re-reads then, not at the next poll. */
function useStripReload(
  view: ShellChatView,
  shown: boolean,
  load: GitChanges["loadGitChanges"]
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

export function useGitChanges(
  chatStore: ChatStore,
  view: ShellChatView,
  surface: MokunSurfaceMode,
  inspector: InspectorState,
  setInspector: Dispatch<SetStateAction<InspectorState>>
): GitChanges {
  const [gitLoading, setGitLoading] = useState(false);
  const ready = view.connection === "ready";
  const isCode = surface === "code";
  const gitRevision = useRef(inspector.gitRevision);
  gitRevision.current = inspector.gitRevision;
  const loadGitChanges = useCallback(
    async (options?: { silent?: boolean }): Promise<void> => {
      if (!isCode) return;
      const silent = options?.silent === true;
      if (!silent) setGitLoading(true);
      try {
        const params = gitChangesParams(gitRevision.current);
        const outcome = await chatStore.executeRaw("loadWorkspaceGitChanges", params);
        if (outcome.kind !== "ok") return;
        setInspector((prev) => gitChangesListed(prev, outcome.result));
      } catch (error) {
        // A surface switch tears the connection down while a silent probe is in flight.
        if (!silent) throw error;
      } finally {
        if (!silent) setGitLoading(false);
      }
    },
    [chatStore, isCode, setInspector]
  );

  // Probe once per workspace; a swapped one drops the previous list first.
  const folderKey = view.stream.workspaceRoot;
  useEffect(() => {
    setInspector(gitCleared);
    if (!ready) return;
    void loadGitChanges({ silent: true });
  }, [ready, folderKey, loadGitChanges, setInspector]);

  // Swift `WorkspaceChangesPanel` (and the explorer's git badges): load on
  // open + silent 4s poll while Changes or Folder is active (not while hidden).
  const { activePanel } = inspector;
  const gitPanelShown =
    isCode && (activePanel === "changes" || activePanel === "folder" || activePanel === null);
  useEffect(() => {
    if (!gitPanelShown || !ready) return;
    // Opening the panel while a surface switch drops the connection is not an error to show.
    loadGitChanges().catch(() => {});
    return pollWhileVisible(() => void loadGitChanges({ silent: true }), 4_000);
  }, [gitPanelShown, ready, loadGitChanges]);

  useStripReload(view, gitPanelShown && ready, loadGitChanges);

  const discardFile = useCallback(
    async (path: string, isUntracked: boolean): Promise<void> => {
      const params = { path, isUntracked };
      const outcome = await chatStore.command("discardWorkspaceGitFile", params);
      if (outcome.kind === "refused") toastReason(outcome);
      else await loadGitChanges();
    },
    [chatStore, loadGitChanges]
  );
  const discardHunk = useCallback(
    async (path: string, patchBody: string): Promise<void> => {
      const params = { path, patchBody };
      const outcome = await chatStore.command("discardWorkspaceGitHunk", params);
      if (outcome.kind === "refused") toastReason(outcome);
      else await loadGitChanges();
    },
    [chatStore, loadGitChanges]
  );
  return { gitLoading, loadGitChanges, discardFile, discardHunk };
}
