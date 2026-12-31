/**
 * The open chat's side of the worktree picker: a code chat without messages
 * offers it in the composer's mode slot, and the first send makes the worktree
 * before the message goes out. A failure keeps the draft; the message is never
 * sent into the project folder instead.
 */

import type { ReactNode } from "react";
import { selectGenerating, type ChatStore, type ChatStoreView } from "../application/chat-store.js";
import { setWorktreePick, useWorktreePick } from "../application/worktree-picks.js";
import { readGitStrip } from "../domain/git-strip.js";
import { hasOwnWorktree, offersWorktreeStart } from "../domain/session-worktree.js";
import type { ComposerSendResult } from "../features/chat/composer-types.js";
import { WorktreeStartPicker } from "../features/chat/WorktreeStartPicker.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

export interface ChatWorktreeStart {
  /** The picker; absent for a chat that offers none. */
  slot: ReactNode | undefined;
  send: (send: () => Promise<ComposerSendResult>) => Promise<ComposerSendResult>;
}

export function useChatWorktreeStart(input: {
  theme: ThemeMode;
  surface: "chat" | "code";
  view: ChatStoreView;
  chatStore: ChatStore;
  commands: AppCommands;
}): ChatWorktreeStart {
  const { view, commands, chatStore } = input;
  const sessionId = view.focusedSessionId;
  const pick = useWorktreePick(sessionId);
  const row = commands.sessions.sessions.find((session) => session.id === sessionId);
  const strip = readGitStrip(view.stream.scalars.gitStrip);
  const offered = offersWorktreeStart({
    surface: input.surface,
    ready: commands.ready,
    settled: view.stream.sessionId === sessionId && !view.stream.needsFreshSnapshot,
    messageCount: view.stream.messages.length,
    generating: selectGenerating(view),
    inRepository: strip !== null,
    ownWorktree: view.stream.workingCopyRoot !== null || (row ? hasOwnWorktree(row) : false),
    imported: Boolean(row?.importedFrom)
  });
  if (!offered || !sessionId) return { slot: undefined, send: (send) => send() };
  return {
    slot: (
      <WorktreeStartPicker
        mode={input.theme}
        branch={strip?.branch ?? null}
        uncommittedFiles={strip?.changedFiles}
        pick={pick}
        onPick={(next) => setWorktreePick(sessionId, next)}
      />
    ),
    send: async (send) => {
      if (!pick) return send();
      const started = await commands.startSessionWorktree(sessionId, pick.branchName);
      if (!started.ok) return { ok: false, queued: false, reason: started.reason };
      setWorktreePick(sessionId, null);
      // The send goes to the focused chat, which must still be this one.
      if (chatStore.getSnapshot().focusedSessionId !== sessionId) {
        return { ok: false, queued: false };
      }
      return send();
    }
  };
}
