/**
 * The navigation sidebar element. Every handler goes through
 * `useStableActions` and every data prop is held by identity, so the element
 * (and the memoized `Sidebar` / `SessionList` / rows under it) is rebuilt only
 * when the catalog, selection, activity or shell state it shows changes — not
 * on each root render.
 */

import { useCallback, useMemo, useRef } from "react";
import type { JSX } from "react";
import { Sidebar } from "../features/shell/Sidebar.js";
import { DesignSidebarTree, type DesignSidebar } from "../features/design/DesignSidebarTree.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import { designSidebarChats } from "./design-sidebar.js";
import type { SessionSummary } from "../application/session-store.js";
import { sessionListState } from "../features/sessions/session-list-state.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { SHARED_CHAT_PROJECT_ID } from "../domain/new-chat-target.js";
import { uiText } from "../i18n/ui-text.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";
import { useChatTreeConfig } from "./use-chat-tree-config.js";
import { useCodeTreeConfig, type CodeHomeSupport } from "./use-code-tree-config.js";

function useSidebarActions(
  input: ShellNodesInput,
  design: DesignSidebar | null,
  /** The Code tree routes a chat of another folder; false selects here. */
  openCodeChat: (id: string) => boolean
) {
  const { commands, surface, chatDestination } = input;
  const isChat = surface === "chat";
  // The Code tab with no Code folder open (the Chat Workspace is the window's): its start page is the way in.
  const codeEntry = surface === "code" ? input.codeEntry : undefined;
  return useStableActions({
    onSelectProject: (id: string) => {
      if (design) return design.onOpen(id);
      chatDestination?.leave();
      const project = commands.projects.find((entry) => entry.id === id);
      if (project?.workspaceRoot) input.onOpenWorkspace?.(project.workspaceRoot, project.name);
    },
    onDeleteProject: (id: string, root: string) =>
      void commands.deleteProject(id, root).catch((error: unknown) => {
        showToast(uiText("projects.page.deleteIncomplete", { error: unknownErrorMessage(error) }), {
          isError: true
        });
      }),
    onSelectSession: (id: string) => {
      if (openCodeChat(id)) return;
      input.onDismissModal();
      chatDestination?.leave();
      void commands.selectSession(id);
    },
    onRenameSession: (id: string, title: string) => void commands.renameSession(id, title),
    onDeleteSession: (id: string) => void commands.deleteSession(id),
    onArchiveSession: (id: string, archived: boolean) => commands.setSessionArchived(id, archived),
    onPinSession: (id: string, pinned: boolean) => void commands.setSessionPinned(id, pinned),
    onMakeAgentSession: (session: SessionSummary) => {
      void commands.agentPrefillFor(session.id, session.title).then((prefill) => {
        // The automation made from a chat starts in that chat's project.
        const home = session.projectId;
        if (prefill) {
          chatDestination?.openAgentFromChat({
            ...prefill,
            homeProjectId: home && home !== SHARED_CHAT_PROJECT_ID ? home : null
          });
        }
      });
    },
    onCreateSession: () => {
      if (codeEntry) return void codeEntry.enter();
      input.onDismissModal();
      chatDestination?.leave();
      void commands.createSession();
    },
    // Only the Chat tab starts incognito chats; the Design tab lists its own tree.
    onCreateIncognitoSession:
      isChat && !design
        ? () => {
            input.onDismissModal();
            chatDestination?.leave();
            void commands.createSession({ incognito: true });
          }
        : undefined,
    // The code runtime binds a chat to a worktree; Chat and Design chats are not git checkouts,
    // and a Code tab with no folder open has nothing to branch.
    onCreateWorktreeSession:
      surface === "code" && !codeEntry
        ? (branchName: string) => {
            input.onDismissModal();
            chatDestination?.leave();
            return commands.createWorktreeSession(branchName);
          }
        : undefined,
    onDiscardWorktree: surface === "code" ? commands.discardSessionWorktree : undefined,
    onNewProject: design ? design.onNewFolder : isChat ? input.onNewProject : undefined,
    onOpenProjects: design ? () => design.onOpen(null) : undefined,
    onOpenSettings: input.onOpenSettings,
    onOpenCustomize: input.onOpenCustomize,
    onCopyWorkspacePath: input.onCopyWorkspacePath,
    onRevealWorkspace: input.onRevealWorkspace
  });
}

export function useSidebarNode(input: ShellNodesInput): {
  node: JSX.Element;
  codeHome: CodeHomeSupport;
} {
  const {
    theme,
    workspaceName,
    workspaceRoot,
    commands,
    view,
    surface,
    modal,
    onOpenSearch,
    onOpenArchive,
    design = null,
    chatDestination
  } = input;

  // The switcher card is the Design tab's header; the Chat and Code tabs list their tree instead.
  const subtitle = design?.header.subtitle;
  const allProjects = commands.projects;
  // Design projects live in the Design tab; the Chat tab lists the others.
  const projects = useMemo(
    () => (design ? design.projects : allProjects.filter((project) => !project.design)),
    [design, allProjects]
  );

  const codeChat = useRef<(id: string) => boolean>(() => false);
  const sidebarActions = useSidebarActions(input, design, (id) => codeChat.current(id));
  // The code runtime answers "Open in Design"; the Chat and Design tabs are connected to the chat runtime.
  const treeActions = useStableActions({
    onCreateSession: sidebarActions.onCreateSession,
    onOpenInDesign:
      surface === "code" && !design && input.openWorkspaceInDesign
        ? () => input.openWorkspaceInDesign?.()
        : undefined
  });
  // The Code tab lists every code folder with its chats (the Mac's project tree) in the desktop shell.
  const codeTree = useCodeTreeConfig(input, surface === "code" && !design, treeActions);
  codeChat.current = codeTree.openChat;
  const chatTree = useChatTreeConfig(
    input,
    projects,
    surface === "chat" && !design,
    sidebarActions.onCreateSession
  );
  // The Design tab's chat tree and the Search / Archive rows call the latest commands too.
  const sideCommands = useStableActions({
    openSearch: onOpenSearch,
    openArchive: onOpenArchive,
    dismissModal: input.onDismissModal,
    selectSession: commands.selectSession,
    createSession: commands.createSession,
    renameSession: commands.renameSession,
    setSessionPinned: commands.setSessionPinned,
    setSessionArchived: commands.setSessionArchived,
    deleteSession: commands.deleteSession
  });

  const hasSearch = onOpenSearch !== undefined;
  const onSearch = useMemo(
    () => (hasSearch ? () => sideCommands.openSearch?.("all") : undefined),
    [hasSearch, sideCommands]
  );

  // The Archive row is there while the runtime is reachable.
  const connected = view.connection === "ready" && onOpenArchive !== undefined;
  const openArchive = useCallback(() => sideCommands.openArchive?.(), [sideCommands]);

  const sessions = commands.sessions;
  const listState = sessionListState(view.connection, sessions.listed === true);
  const activity = codeTree.rowActivity;
  const body = useMemo(
    () =>
      design ? (
        <DesignSidebarTree
          mode={theme}
          design={design}
          chats={designSidebarChats(
            { sessions, ...sideCommands },
            activity,
            sideCommands.dismissModal
          )}
          onSearch={onSearch}
          onOpenArchive={connected ? openArchive : undefined}
        />
      ) : null,
    [design, sideCommands, theme, sessions, activity, onSearch, connected, openArchive]
  );

  // One element identity per shown state, so the window chrome that hosts it can skip too.
  const node = useMemo(
    () => (
      <Sidebar
        {...sidebarActions}
        mode={theme}
        workspaceName={design ? design.header.title : workspaceName}
        sessions={sessions.sessions}
        projects={projects}
        listState={listState}
        onRetryLoad={commands.retryConnection}
        activeProjectIcon={design?.header.icon}
        activeProjectColor={design?.header.color}
        activeProjectSubtitle={subtitle}
        workspacePath={workspaceRoot}
        connection={view.connection}
        sessionActivity={activity}
        selectedSessionId={sessions.selectedSessionId}
        activeModal={modal?.kind ?? null}
        onSearch={onSearch}
        onOpenArchive={connected ? openArchive : undefined}
        body={body}
        destinations={design ? undefined : chatDestination?.sidebar}
        chatTree={chatTree}
        codeTree={codeTree.config}
      />
    ),
    [
      sidebarActions,
      theme,
      design,
      workspaceName,
      sessions,
      projects,
      subtitle,
      workspaceRoot,
      view.connection,
      listState,
      commands.retryConnection,
      activity,
      modal?.kind,
      onSearch,
      connected,
      openArchive,
      body,
      chatDestination?.sidebar,
      chatTree,
      codeTree.config
    ]
  );
  return { node, codeHome: codeTree.home };
}
