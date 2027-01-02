/**
 * The entries of a sidebar chat row's context menu: rename, runtime-owned
 * filing (pin / archive), "Discard worktree" for a chat with its own worktree
 * (kept, disabled with its reason, while the chat is mid-run — P4) and delete.
 */

import type { SessionRowStatus } from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import { hasOwnWorktree } from "../../domain/session-worktree.js";
import { uiText } from "../../i18n/ui-text.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";

export interface SessionMenuActions {
  rename: (session: SessionSummary) => void;
  pin?: ((id: string, pinned: boolean) => void) | undefined;
  archive?: ((id: string, archived: boolean) => void) | undefined;
  discardWorktree?: ((session: SessionSummary) => void) | undefined;
  /** "Move to Project…" (the Chat tab's project tree); the runtime decides whether the move may happen. */
  move?: ((session: SessionSummary) => void) | undefined;
  /** "Make an agent from this chat"; offered for the open chat only (its transcript is the one loaded). */
  makeAgent?: ((session: SessionSummary) => void) | undefined;
  openSessionId?: string | null | undefined;
  remove: (session: SessionSummary) => void;
}

function worktreeEntries(
  session: SessionSummary,
  status: SessionRowStatus | null,
  discard: (session: SessionSummary) => void
): MenuEntry[] {
  const busy = status !== null && status !== "error";
  return [
    {
      kind: "item",
      id: "discard-worktree",
      label: uiText("sessions.worktree.discard"),
      icon: "x-circle",
      disabled: busy,
      onSelect: () => discard(session)
    },
    ...(busy
      ? [
          {
            kind: "header" as const,
            id: "discard-worktree-why",
            label: uiText("sessions.worktree.runningFirst"),
            note: true
          }
        ]
      : [])
  ];
}

export function sessionMenuEntries(
  session: SessionSummary,
  status: SessionRowStatus | null,
  actions: SessionMenuActions
): MenuEntry[] {
  const { pin, archive, discardWorktree, makeAgent, move } = actions;
  return [
    {
      kind: "item",
      id: "rename",
      label: uiText("nav.sessionList.rename"),
      icon: "pencil",
      onSelect: () => actions.rename(session)
    },
    ...(pin && session.archivedAt === undefined
      ? [
          {
            kind: "item" as const,
            id: "pin",
            label: uiText(
              session.pinnedAt !== undefined ? "nav.sessionList.unpin" : "nav.sessionList.pin"
            ),
            icon: "push-pin",
            onSelect: () => pin(session.id, session.pinnedAt === undefined)
          }
        ]
      : []),
    ...(archive
      ? [
          {
            kind: "item" as const,
            id: "archive",
            label: uiText(
              session.archivedAt !== undefined
                ? "nav.sessionList.unarchive"
                : "nav.sessionList.archive"
            ),
            icon: "archive",
            onSelect: () => archive(session.id, session.archivedAt === undefined)
          }
        ]
      : []),
    ...(move && session.archivedAt === undefined
      ? [
          {
            kind: "item" as const,
            id: "move",
            label: uiText("chatTree.move.menu"),
            icon: "arrow-right",
            onSelect: () => move(session)
          }
        ]
      : []),
    ...(makeAgent && session.id === actions.openSessionId
      ? [
          {
            kind: "item" as const,
            id: "make-agent",
            label: uiText("agents.fromChat.menu"),
            icon: "lightning",
            onSelect: () => makeAgent(session)
          }
        ]
      : []),
    ...(discardWorktree && hasOwnWorktree(session)
      ? worktreeEntries(session, status, discardWorktree)
      : []),
    { kind: "separator", id: "sep" },
    {
      kind: "item",
      id: "delete",
      label: uiText("nav.sessionList.delete"),
      icon: "trash",
      destructive: true,
      onSelect: () => actions.remove(session)
    }
  ];
}

/** Deleting a chat removes no git work, so the question says where that stays. */
export const deleteMessage = (session: SessionSummary): string =>
  uiText(`nav.sessionList.${hasOwnWorktree(session) ? "deleteKeepsWorktree" : "deleteMessage"}`, {
    title: chatDisplayTitle(session.title)
  });
