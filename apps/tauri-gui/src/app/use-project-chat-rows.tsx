/**
 * The chat rows of a project home: their menu (the sidebar row's entries, "Move to Project…" included),
 * rename in place, the delete confirm and the move sheet. The runtime decides every move and delete.
 */

import { useState, type JSX } from "react";
import { sessionRowStatus, type SessionActivityMap } from "../application/session-activity.js";
import type { SessionSummary } from "../application/session-store.js";
import { uiText } from "../i18n/ui-text.js";
import { DeleteSessionDialog } from "../features/sessions/SessionList.js";
import { sessionMenuEntries } from "../features/sessions/session-menu.js";
import type { ChatTreeConfig } from "../features/sessions/ChatProjectTree.js";
import { useChatTree } from "../features/sessions/use-chat-tree.js";
import { ContextMenu } from "../ui/primitives/Menu.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

export interface ProjectChatRows {
  renamingId: string | null;
  openMenu: (session: SessionSummary, x: number, y: number) => void;
  rename: (id: string, title: string) => void;
  cancelRename: () => void;
  /** The menu, the delete confirm and the move sheet. */
  layer: JSX.Element;
}

export function useProjectChatRows(input: {
  mode: ThemeMode;
  commands: AppCommands;
  chatTree: ChatTreeConfig | undefined;
  sessions: readonly SessionSummary[];
  activity: SessionActivityMap;
}): ProjectChatRows {
  const { mode, commands, chatTree, activity } = input;
  const move = useChatTree({
    mode,
    config: chatTree,
    sessions: [...input.sessions],
    showUndo: () => undefined
  });
  const [menu, setMenu] = useState<{ session: SessionSummary; x: number; y: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<SessionSummary | null>(null);
  const layer = (
    <>
      {move.layer}
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("nav.sessionList.actions")}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={sessionMenuEntries(menu.session, sessionRowStatus(activity[menu.session.id]), {
            rename: (session) => setRenamingId(session.id),
            pin: (id, pinned) => void commands.setSessionPinned(id, pinned),
            archive: (id, archived) => void commands.setSessionArchived(id, archived),
            move: chatTree ? move.beginMove : undefined,
            remove: setDeleteCandidate
          })}
        />
      ) : null}
      {deleteCandidate ? (
        <DeleteSessionDialog
          mode={mode}
          session={deleteCandidate}
          onDismiss={() => setDeleteCandidate(null)}
          onConfirm={(id) => {
            setDeleteCandidate(null);
            void commands.deleteSession(id);
          }}
        />
      ) : null}
    </>
  );
  return {
    renamingId,
    openMenu: (session, x, y) => setMenu({ session, x, y }),
    rename: (id, title) => {
      setRenamingId(null);
      if (title.trim().length > 0) void commands.renameSession(id, title.trim());
    },
    cancelRename: () => setRenamingId(null),
    layer
  };
}
