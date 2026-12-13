/**
 * Sidebar-embedded session list: the compact top rows (New chat, Search, the
 * destinations), the chats as one unlabelled run (pinned first, then the runtime's
 * order) of single-line `SessionListRow`s, and an "Archive" row pinned under the list that opens the Archive page.
 * Rename and delete live in the context menu (no hover-revealed buttons);
 * delete confirms through the "Delete Conversation?" alert. Pin / Archive are
 * runtime-owned filing: the catalog arrives in the runtime's order, archived
 * chats leave the list (they live on the Archive page) and archive is undone in
 * place. Searching is the palette's job. Presentational — catalog state lives
 * in `session-store.ts`.
 */

import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { QuietActionRow } from "./ChatTreeParts.js";
import type { HTMLAttributes, JSX } from "react";
import { memo, useCallback, useRef, useState } from "react";
import {
  archiveRowVisible,
  isListedSession,
  splitSessionCatalog,
  type SessionSummary
} from "../../application/session-store.js";
import {
  EMPTY_SESSION_ACTIVITY,
  sessionRowStatus,
  type SessionActivityMap
} from "../../application/session-activity.js";
import {
  iconSizes,
  paletteFor,
  sidebarMetrics,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import { ChatDeleteDialog } from "./ChatDeleteDialog.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import { SessionListRow } from "./SessionListRow.js";
import { sessionMenuEntries } from "./session-menu.js";
import { NewWorktreeChat, type CreateWorktreeChat } from "./NewWorktreeChat.js";
import { SessionWorktreeDiscardDialogs } from "./SessionWorktreeDiscardDialogs.js";
import { useWorktreeDiscard, type DiscardSend } from "./use-worktree-discard.js";
import { SidebarDestinationRows, type SidebarDestinations } from "./SidebarDestinationRows.js";
import { ArchiveUndoLine, type ArchiveUndo } from "./ArchiveUndoLine.js";
import { pinnedFirst } from "./chat-project-tree.js";
import { CodeProjectTree, type CodeTreeConfig } from "./CodeProjectTree.js";
import { codeArchivedCount } from "./code-project-tree.js";
import { SidebarListSkeleton } from "./SidebarListSkeleton.js";
import type { SessionListState } from "./session-list-state.js";
import {
  ChatProjectTree,
  LIST_STYLE,
  type ChatTreeConfig,
  type RenderChatRow
} from "./ChatProjectTree.js";
import { useChatTree, type ChatTreeController } from "./use-chat-tree.js";
import { ArchiveRow, NAV_ROW, NewChatRow, SidebarSearchRow } from "./SidebarNavRow.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SessionListProps {
  mode: ThemeMode;
  sessions: SessionSummary[];
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onDeleteSession: (id: string) => void;
  /** Archive / restore; resolves true when the runtime applied it (offers Undo). */
  onArchiveSession?: ((id: string, archived: boolean) => Promise<boolean>) | undefined;
  onPinSession?: ((id: string, pinned: boolean) => void) | undefined;
  /** Opens the agent editor filled from the open chat (its row's menu offers it). */
  onMakeAgentSession?: ((session: SessionSummary) => void) | undefined;
  /** Renders the "New chat" action row when provided (Swift parity). */
  onCreateSession?: (() => void) | undefined;
  /** Chat tab: the ghost button on "New chat" starts an incognito chat. */
  onCreateIncognitoSession?: (() => void) | undefined;
  /** Code surface: a "New chat in a worktree" button beside "New chat". */
  onCreateWorktreeSession?: CreateWorktreeChat | undefined;
  /** Offers "Discard worktree" on a chat with its own worktree; the runtime removes it. */
  onDiscardWorktree?: DiscardSend | undefined;
  /** Runtime `sessionActivity`: every live chat's status badge (running, asks, error). */
  activity?: SessionActivityMap | undefined;
  /** Rows below "New chat" (Chat: Projects / Library / Agents, Code: Agents); a page on screen unselects the chat row. */
  destinations?: SidebarDestinations | undefined;
  /** The Search row; it opens the palette on "Everywhere". */
  onSearch?: (() => void) | undefined;
  /** The list's last row: opens the Archive page. */
  onOpenArchive?: (() => void) | undefined;
  /** Chat tab: the chats as a project tree (`sessions` are every chat project's rows); absent: one plain run. */
  chatTree?: ChatTreeConfig | undefined;
  /** Code tab: every code folder as a tree with its chats; `activity` then carries every folder's rows. */
  codeTree?: CodeTreeConfig | undefined;
  /** Before the first answer the list shows a skeleton, with the runtime unreachable an error and its retry; default ready. */
  listState?: SessionListState | undefined;
  /** The retry of the error state: it reconnects. */
  onRetryLoad?: (() => void) | undefined;
}

/** The delete confirmation of a chat row: with the chat's files when it has some. */
export function DeleteSessionDialog({
  mode,
  session,
  onDismiss,
  onConfirm
}: {
  mode: ThemeMode;
  session: SessionSummary;
  onDismiss: () => void;
  onConfirm: (id: string) => void;
}): JSX.Element {
  return (
    <ChatDeleteDialog
      mode={mode}
      sessionId={session.id}
      title={uiText("library.chatDelete.title")}
      plain={{
        title: uiText("nav.sessionList.deleteTitle"),
        message: uiText("nav.sessionList.deleteMessage", {
          title: chatDisplayTitle(session.title)
        }),
        cancel: uiText("nav.sessionList.cancel"),
        confirm: uiText("nav.sessionList.delete")
      }}
      onDismiss={onDismiss}
      onConfirm={() => onConfirm(session.id)}
    />
  );
}

/** The list before it has anything to show: its first answer on the way, or no runtime to answer. */
function ListPending(props: {
  mode: ThemeMode;
  state: Exclude<SessionListState, "ready">;
  onRetry: (() => void) | undefined;
}): JSX.Element {
  if (props.state === "loading") {
    return (
      <SidebarListSkeleton mode={props.mode} rows={7} label={uiText("chatTree.loadingChats")} />
    );
  }
  return (
    <div role="status" style={{ paddingTop: 8 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: NAV_ROW.iconGap,
          height: NAV_ROW.height,
          padding: `0 ${NAV_ROW.insetX}px`,
          color: paletteFor(props.mode).inkMuted,
          ...sizeStyle("body", "regular")
        }}
      >
        <span
          style={{ width: sidebarMetrics.iconColumnWidth, display: "inline-flex", flexShrink: 0 }}
        >
          <PhosphorGlyph id="warning" size={iconSizes.toolbar} />
        </span>
        {uiText("chatTree.loadFailed")}
      </div>
      {props.onRetry ? (
        <QuietActionRow
          mode={props.mode}
          level={1}
          label={uiText("archive.retry")}
          onClick={props.onRetry}
        />
      ) : null}
    </div>
  );
}

/**
 * Extra air under "New chat", over the 2 pt gap of the rows below it.
 * @provenance design
 */
const NEW_CHAT_GAP = 8;

/** The compact rows above the list: New chat, Search and the destinations. */
function SessionListTop({
  mode,
  destinations,
  onCreateSession,
  onCreateIncognitoSession,
  onCreateWorktreeSession,
  onSearch
}: Pick<
  SessionListProps,
  | "mode"
  | "destinations"
  | "onCreateSession"
  | "onCreateIncognitoSession"
  | "onCreateWorktreeSession"
  | "onSearch"
>): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "12px 12px 0" }}>
      {onCreateSession ? (
        // New chat is the primary action: a row, set apart from the destinations below it.
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: NEW_CHAT_GAP }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <NewChatRow
              mode={mode}
              onClick={onCreateSession}
              onIncognito={onCreateIncognitoSession}
            />
          </div>
          {onCreateWorktreeSession ? (
            <NewWorktreeChat mode={mode} onCreate={onCreateWorktreeSession} />
          ) : null}
        </div>
      ) : null}
      {onSearch ? <SidebarSearchRow mode={mode} onOpen={onSearch} /> : null}
      {destinations ? <SidebarDestinationRows mode={mode} destinations={destinations} /> : null}
    </div>
  );
}

/** The chats as one unlabelled run. */
function ChatRun({
  sessions,
  renderRow
}: {
  sessions: readonly SessionSummary[];
  renderRow: (session: SessionSummary) => JSX.Element;
}): JSX.Element {
  return <ul style={LIST_STYLE}>{pinnedFirst(sessions).map((session) => renderRow(session))}</ul>;
}

/** The list under the top rows: the Chat or Code tab's project tree, else one plain run. */
function ListBody(p: {
  mode: ThemeMode;
  chatTree: ChatTreeConfig | undefined;
  chat: ChatTreeController;
  codeTree: CodeTreeConfig | undefined;
  selectedSessionId: string | null;
  activity: SessionActivityMap;
  active: SessionSummary[];
  renderRow: RenderChatRow;
  listState: SessionListState;
  onRetryLoad: (() => void) | undefined;
}): JSX.Element {
  const rows = p.codeTree
    ? [...(p.codeTree.activeSessions ?? []), ...p.codeTree.sessions]
    : p.active;
  // Nothing to show yet: a skeleton or the error stands in for "No chats yet".
  if (p.listState !== "ready" && rows.length === 0) {
    return <ListPending mode={p.mode} state={p.listState} onRetry={p.onRetryLoad} />;
  }
  if (p.chatTree) {
    return (
      <ChatProjectTree
        mode={p.mode}
        tree={p.chat.tree}
        view={p.chat.view}
        drag={p.chat.drag}
        config={p.chatTree}
        selectedSessionId={p.selectedSessionId}
        activity={p.activity}
        renderRow={p.renderRow}
        onProjectMenu={p.chat.projectActions.open}
      />
    );
  }
  if (p.codeTree) {
    return (
      <CodeProjectTree
        mode={p.mode}
        config={p.codeTree}
        selectedSessionId={p.selectedSessionId}
        rowActivity={p.activity}
        renderRow={p.renderRow}
      />
    );
  }
  return <ChatRun sessions={p.active} renderRow={(row) => p.renderRow(row, {})} />;
}

/** The inline rename of a row. The handlers keep one identity for the life of the list (the draft is read through a ref), so the memoized rows skip unrelated list renders. */
function useSessionRename(onRenameSession: (id: string, title: string) => void) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameDraft = useRef(renameValue);
  renameDraft.current = renameValue;
  const startRename = useCallback((session: SessionSummary): void => {
    setRenameValue(session.title ?? "");
    setRenamingId(session.id);
  }, []);
  const commitRename = useCallback(
    (id: string): void => {
      const title = renameDraft.current.trim();
      setRenamingId(null);
      if (title.length > 0) onRenameSession(id, title);
    },
    [onRenameSession]
  );
  const cancelRename = useCallback(() => setRenamingId(null), []);
  return {
    renamingId,
    renameValue,
    setRenameValue,
    startRename,
    commitRename,
    cancelRename,
    stopRenaming: cancelRename
  };
}

function SessionListView({
  mode,
  sessions,
  selectedSessionId,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
  onArchiveSession,
  onPinSession,
  onMakeAgentSession,
  onCreateSession,
  onCreateIncognitoSession,
  onCreateWorktreeSession,
  onDiscardWorktree,
  activity = EMPTY_SESSION_ACTIVITY,
  destinations,
  onSearch,
  onOpenArchive,
  chatTree,
  codeTree,
  listState = "ready",
  onRetryLoad
}: SessionListProps): JSX.Element {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<SessionSummary | null>(null);
  const [undo, setUndo] = useState<ArchiveUndo | null>(null);
  const worktreeDiscard = useWorktreeDiscard(onDiscardWorktree);
  const clearUndo = useCallback(() => setUndo(null), []);
  const chat = useChatTree({ mode, config: chatTree, sessions, showUndo: setUndo });
  const catalog = splitSessionCatalog(sessions.filter(isListedSession));
  const active = catalog.active;
  // The folders the Code tree lists, not only the open one; archived projects count with the chats.
  const archivedCount =
    (codeTree
      ? codeArchivedCount(
          codeTree.folders,
          codeTree.active,
          codeTree.activeSessions,
          codeTree.sessions
        )
      : catalog.archived.length) + (chatTree?.archivedProjectIds.size ?? 0);
  const showsArchiveRow = archiveRowVisible(archivedCount, destinations?.current === "archive");

  const fileArchived = (session: SessionSummary, archived: boolean): void => {
    if (!onArchiveSession) return;
    void onArchiveSession(session.id, archived).then((ok) => {
      if (ok && archived) setUndo({ id: session.id, title: chatDisplayTitle(session.title) });
    });
  };

  const rename = useSessionRename(onRenameSession);
  const { renamingId, renameValue, setRenameValue, startRename, commitRename, cancelRename } =
    rename;
  const openMenu = useCallback((id: string, x: number, y: number) => setMenu({ id, x, y }), []);
  const requestDelete = useCallback((session: SessionSummary) => setDeleteCandidate(session), []);
  const menuSession = menu ? sessions.find((session) => session.id === menu.id) : undefined;
  const renderRow = (
    session: SessionSummary,
    rowProps?: HTMLAttributes<HTMLLIElement>
  ): JSX.Element => (
    <li
      key={session.id}
      className="cx-row-in"
      style={{ position: "relative", borderRadius: NAV_ROW.radius }}
      {...rowProps}
    >
      <SessionListRow
        mode={mode}
        session={session}
        selected={session.id === selectedSessionId && !destinations?.current}
        status={sessionRowStatus(activity[session.id])}
        done={activity[session.id]?.done === true}
        menuOpen={menu?.id === session.id}
        renaming={renamingId === session.id}
        renameValue={renamingId === session.id ? renameValue : ""}
        onRenameValue={setRenameValue}
        onCommitRename={commitRename}
        onCancelRename={cancelRename}
        onSelect={onSelectSession}
        onOpenMenu={openMenu}
        onStartRename={startRename}
        onRequestDelete={requestDelete}
      />
    </li>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      <SessionListTop
        mode={mode}
        destinations={destinations}
        onCreateSession={onCreateSession}
        onCreateIncognitoSession={onCreateIncognitoSession}
        onCreateWorktreeSession={onCreateWorktreeSession}
        onSearch={onSearch}
      />

      {undo ? (
        <ArchiveUndoLine
          mode={mode}
          undo={undo}
          onExpire={clearUndo}
          onUndo={() => {
            setUndo(null);
            if (undo.run) undo.run();
            else void onArchiveSession?.(undo.id, false);
          }}
        />
      ) : null}

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 12px 14px" }}>
        <ListBody
          mode={mode}
          chatTree={chatTree}
          chat={chat}
          codeTree={codeTree}
          selectedSessionId={selectedSessionId}
          activity={activity}
          active={active}
          renderRow={renderRow}
          listState={listState}
          onRetryLoad={onRetryLoad}
        />
      </div>
      {/* Pinned under the list (right above Settings), so it stays in reach however long the list grows. */}
      {onOpenArchive && showsArchiveRow ? (
        <div style={{ flexShrink: 0, padding: "4px 10px" }}>
          <ArchiveRow
            mode={mode}
            active={destinations?.current === "archive"}
            count={archivedCount}
            onOpen={onOpenArchive}
          />
        </div>
      ) : null}

      {menu && menuSession ? (
        <ContextMenu
          mode={mode}
          label={uiText("nav.sessionList.actions")}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={sessionMenuEntries(menuSession, sessionRowStatus(activity[menuSession.id]), {
            rename: startRename,
            pin: onPinSession,
            archive: onArchiveSession
              ? (id, archived) => {
                  const session = sessions.find((entry) => entry.id === id);
                  if (session) fileArchived(session, archived);
                }
              : undefined,
            move: chatTree ? chat.beginMove : undefined,
            discardWorktree: onDiscardWorktree ? worktreeDiscard.begin : undefined,
            makeAgent: onMakeAgentSession,
            openSessionId: selectedSessionId,
            remove: setDeleteCandidate
          })}
        />
      ) : null}

      <SessionWorktreeDiscardDialogs mode={mode} flow={worktreeDiscard} />
      {chat.projectActions.layer}
      {chat.layer}

      {deleteCandidate ? (
        <DeleteSessionDialog
          mode={mode}
          session={deleteCandidate}
          onDismiss={() => setDeleteCandidate(null)}
          onConfirm={(id) => {
            setDeleteCandidate(null);
            rename.stopRenaming();
            onDeleteSession(id);
          }}
        />
      ) : null}
    </div>
  );
}

export const SessionList = memo(SessionListView);
