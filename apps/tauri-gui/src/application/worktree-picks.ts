/**
 * The worktree a new chat is to get at its first message, held per chat: the
 * composer sets it, and a start whose worktree could not be made leaves its
 * pick with the message, so sending again asks for a worktree again.
 */

import { useSyncExternalStore } from "react";
import type { WorktreePick } from "../domain/session-worktree.js";

const picks = new Map<string, WorktreePick>();
const listeners = new Set<() => void>();

export function setWorktreePick(sessionId: string, pick: WorktreePick | null): void {
  if (pick) picks.set(sessionId, pick);
  else picks.delete(sessionId);
  for (const listener of listeners) listener();
}

export function worktreePickOf(sessionId: string | null): WorktreePick | null {
  return (sessionId && picks.get(sessionId)) || null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useWorktreePick(sessionId: string | null): WorktreePick | null {
  return useSyncExternalStore(subscribe, () => worktreePickOf(sessionId));
}
