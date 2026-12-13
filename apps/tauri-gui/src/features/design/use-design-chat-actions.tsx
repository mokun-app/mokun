/**
 * Rename, pin, archive and delete for the chats of the open design in the
 * sidebar tree: the context menu, the inline rename and the "Delete
 * Conversation?" confirmation the chat list uses (same words, same rules —
 * the runtime owns filing and deletion).
 */

import { useState, type JSX } from "react";
import type { SessionSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import type { DesignTreeChatRowProps } from "./DesignTreeRows.js";

/** The chat catalog of the open design and what can be done to a chat. */
export interface DesignSidebarChats {
  /** The runtime's session list of the served design folder, in its order. */
  sessions: SessionSummary[];
  selectedSessionId: string | null;
  /** Row status per chat (`sessionRowStatus` of the runtime's activity). */
  statusOf: (sessionId: string) => DesignTreeChatRowProps["status"];
  onSelect: (sessionId: string) => void;
  onCreate: () => void;
  onRename: (sessionId: string, title: string) => void;
  onPin: (sessionId: string, pinned: boolean) => void;
  onArchive: (sessionId: string, archived: boolean) => void;
  onDelete: (sessionId: string) => void;
}

type RowProps = Pick<
  DesignTreeChatRowProps,
  | "renaming"
  | "renameValue"
  | "onRenameValue"
  | "onCommitRename"
  | "onCancelRename"
  | "onMenu"
  | "onStartRename"
  | "onRequestDelete"
>;

export function useDesignChatActions(
  mode: ThemeMode,
  chats: DesignSidebarChats
): { rowProps: (session: SessionSummary) => RowProps; layer: JSX.Element | null } {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<SessionSummary | null>(null);

  const startRename = (session: SessionSummary): void => {
    setRenameValue(session.title ?? "");
    setRenamingId(session.id);
  };
  const commitRename = (id: string): void => {
    const title = renameValue.trim();
    setRenamingId(null);
    if (title) chats.onRename(id, title);
  };
  const rowProps = (session: SessionSummary): RowProps => ({
    renaming: renamingId === session.id,
    renameValue,
    onRenameValue: setRenameValue,
    onCommitRename: () => commitRename(session.id),
    onCancelRename: () => setRenamingId(null),
    onMenu: (x, y) => setMenu({ id: session.id, x, y }),
    onStartRename: () => startRename(session),
    onRequestDelete: () => setDeleting(session)
  });

  const target = menu ? chats.sessions.find((session) => session.id === menu.id) : undefined;
  const entries = (session: SessionSummary): MenuEntry[] => [
    {
      kind: "item",
      id: "rename",
      label: uiText("nav.sessionList.rename"),
      icon: "pencil",
      onSelect: () => startRename(session)
    },
    {
      kind: "item",
      id: "pin",
      label: uiText(
        session.pinnedAt !== undefined ? "nav.sessionList.unpin" : "nav.sessionList.pin"
      ),
      icon: "push-pin",
      onSelect: () => chats.onPin(session.id, session.pinnedAt === undefined)
    },
    {
      kind: "item",
      id: "archive",
      label: uiText("nav.sessionList.archive"),
      icon: "archive",
      onSelect: () => chats.onArchive(session.id, true)
    },
    { kind: "separator", id: "sep" },
    {
      kind: "item",
      id: "delete",
      label: uiText("nav.sessionList.delete"),
      icon: "trash",
      destructive: true,
      onSelect: () => setDeleting(session)
    }
  ];

  const layer =
    (menu && target) || deleting ? (
      <>
        {menu && target ? (
          <ContextMenu
            mode={mode}
            label={uiText("nav.sessionList.actions")}
            x={menu.x}
            y={menu.y}
            entries={entries(target)}
            onClose={() => setMenu(null)}
          />
        ) : null}
        {deleting ? (
          <AlertDialog
            mode={mode}
            title={uiText("nav.sessionList.deleteTitle")}
            message={uiText("nav.sessionList.deleteMessage", {
              title: chatDisplayTitle(deleting.title)
            })}
            onDismiss={() => setDeleting(null)}
            actions={[
              {
                label: uiText("nav.sessionList.cancel"),
                role: "cancel",
                onSelect: () => setDeleting(null)
              },
              {
                label: uiText("nav.sessionList.delete"),
                role: "destructive",
                actionId: "design.chat.delete",
                onSelect: () => {
                  const id = deleting.id;
                  setDeleting(null);
                  setRenamingId(null);
                  chats.onDelete(id);
                }
              }
            ]}
          />
        ) : null}
      </>
    ) : null;
  return { rowProps, layer };
}
