/**
 * The file tree's branch row, wired: it reads the open chat itself, so the
 * inspector around it is not rebuilt for a run's every patch.
 */

import { useMemo, type JSX } from "react";
import type { ChatStore, ChatStoreView } from "../application/chat-store.js";
import { selectGenerating } from "../application/chat-store.js";
import { useChatSelector } from "../application/chat-store-hooks.js";
import { sessionRowStatus } from "../application/session-activity.js";
import { readGitStrip } from "../domain/git-strip.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import { WorktreeBranchRow } from "../features/inspector/WorktreeBranchRow.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

const sessionIdOf = (view: ChatStoreView): string | null => view.focusedSessionId;
const branchOf = (view: ChatStoreView): string | null =>
  readGitStrip(view.stream.scalars.gitStrip)?.branch ?? null;
const inWorktree = (view: ChatStoreView): boolean => view.stream.workingCopyRoot !== null;
/** The same rule as the sidebar row's "Discard worktree". */
function isRunning(view: ChatStoreView): boolean {
  const status = sessionRowStatus(view.sessionActivity[view.focusedSessionId ?? ""]);
  return selectGenerating(view) || (status !== null && status !== "error");
}

function LiveBranchRow(props: {
  mode: ThemeMode;
  chatStore: ChatStore;
  port: Parameters<typeof WorktreeBranchRow>[0]["port"];
}): JSX.Element | null {
  const sessionId = useChatSelector(props.chatStore, sessionIdOf);
  const branch = useChatSelector(props.chatStore, branchOf);
  const worktree = useChatSelector(props.chatStore, inWorktree);
  const running = useChatSelector(props.chatStore, isRunning);
  if (!sessionId) return null;
  return (
    <WorktreeBranchRow
      key={sessionId}
      mode={props.mode}
      sessionId={sessionId}
      branch={branch}
      worktree={worktree}
      running={running}
      port={props.port}
    />
  );
}

export function useWorktreeBranchRow(
  mode: ThemeMode,
  chatStore: ChatStore,
  commands: AppCommands
): JSX.Element {
  const port = useStableActions({
    load: commands.loadSessionWorktree,
    merge: commands.mergeSessionWorktree,
    draft: commands.draftWorktreeCommit,
    combine: async (text: string): Promise<string | null> => {
      const sent = await commands.sendDirect(text);
      return sent.ok ? null : (sent.reason ?? null);
    },
    discard: commands.discardSessionWorktree,
    sessionOf: (id: string) => commands.sessions.sessions.find((session) => session.id === id)
  });
  return useMemo(
    () => <LiveBranchRow mode={mode} chatStore={chatStore} port={port} />,
    [mode, chatStore, port]
  );
}
