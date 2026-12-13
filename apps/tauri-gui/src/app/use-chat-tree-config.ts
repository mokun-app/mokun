/**
 * What the Chat tab's project tree can do beyond listing: new chats in a
 * project, its settings, pin, storage, delete and the chat move. Every action
 * goes through the app's commands; the handlers keep one identity so the
 * memoized sidebar only rebuilds when the project catalog changes.
 */

import { useMemo } from "react";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { nextProjectAfterDelete } from "../features/projects/project-rules.js";
import type { ChatTreeConfig } from "../features/sessions/ChatProjectTree.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import type { StartRequest } from "../application/start-chat.js";
import { uiText } from "../i18n/ui-text.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

/** What the tree's actions need of the shell (the sidebar and a project home both build one). */
export type ChatTreeConfigInput = Pick<
  ShellNodesInput,
  | "commands"
  | "chatDestination"
  | "workspaceRoot"
  | "onOpenWorkspace"
  | "onDismissModal"
  | "onNewProject"
>;

export function useChatTreeConfig(
  input: ChatTreeConfigInput,
  projects: ChatProjectSummary[],
  enabled: boolean,
  onNewChat?: () => void
): ChatTreeConfig | undefined {
  const { commands, chatDestination, workspaceRoot } = input;
  const actions = useStableActions({
    onNewProject: input.onNewProject,
    onOpenProject: (project: ChatProjectSummary) => {
      input.onDismissModal();
      chatDestination?.openProjectHome(project.id);
    },
    onNewChatIn: (project: ChatProjectSummary) => {
      input.onDismissModal();
      chatDestination?.leave();
      void commands.createSession({ chatProjectId: project.id });
    },
    onNewAutomationIn: (project: ChatProjectSummary) => {
      input.onDismissModal();
      chatDestination?.openAgentFromChat({ homeProjectId: project.id });
    },
    onStartChatIn: async (project: ChatProjectSummary, request: StartRequest) => {
      // The home stays until the chat is started, so a failure keeps what was typed and staged.
      await commands.startChat(request, { chatProjectId: project.id });
      input.onDismissModal();
      chatDestination?.leave();
    },
    // The project's settings are its home's Settings tab; it is read by name, nothing is served.
    onOpenProjectSettings: (project: ChatProjectSummary) => {
      input.onDismissModal();
      chatDestination?.openProjectHome(project.id, { section: "general" });
    },
    onTogglePin: (project: ChatProjectSummary) => {
      void commands
        .updateProject({ id: project.id, pinned: project.pinned !== true })
        .catch(() => showToast(uiText("chatTree.pinFailed"), { isError: true }));
    },
    onReorderProjects: async (ids: string[]) => {
      try {
        await commands.reorderProjects(ids);
      } catch (error) {
        showToast(unknownErrorMessage(error), { isError: true });
      }
    },
    onRevealStorage: (project: ChatProjectSummary) => {
      if (project.workspaceRoot) void openManagedPath(project.workspaceRoot, true).catch(() => {});
    },
    onCopyStoragePath: (project: ChatProjectSummary) => {
      if (project.workspaceRoot) void navigator.clipboard?.writeText(project.workspaceRoot);
    },
    onArchiveProject: async (project: ChatProjectSummary) => {
      try {
        await commands.updateProject({ id: project.id, archived: true });
      } catch (error) {
        showToast(unknownErrorMessage(error), { isError: true });
        return;
      }
      showToast(uiText("chatTree.archivedToast", { name: project.name }), { isError: false });
      // Archiving the open project returns to the chats without a project.
      const open =
        chatDestination?.destination?.page === "projectHome" &&
        chatDestination.destination.projectId === project.id;
      if (open) chatDestination?.leave();
      if (project.workspaceRoot === workspaceRoot) {
        const shared = commands.projects.find((entry) => entry.isSharedChatSpace === true);
        if (shared?.workspaceRoot) input.onOpenWorkspace?.(shared.workspaceRoot, shared.name);
      }
      await commands.refreshSessions();
    },
    onDeleteProject: async (project: ChatProjectSummary) => {
      if (!project.workspaceRoot) return;
      const wasServed = project.workspaceRoot === workspaceRoot;
      await commands.deleteProject(project.id, project.workspaceRoot);
      // The served project is gone: serve the next one so the shell never rests on it.
      const next = wasServed ? nextProjectAfterDelete(project.id, projects) : undefined;
      if (next?.workspaceRoot) input.onOpenWorkspace?.(next.workspaceRoot, next.name);
      await commands.refreshSessions();
    },
    moveSession: commands.moveSession
  });
  const openProjectId =
    chatDestination?.destination?.page === "projectHome"
      ? chatDestination.destination.projectId
      : null;
  const archived = commands.archivedProjects;
  const archivedProjectIds = useMemo(
    () => new Set(archived.map((project) => project.id)),
    [archived]
  );
  return useMemo(
    () =>
      enabled ? { projects, openProjectId, archivedProjectIds, onNewChat, ...actions } : undefined,
    [enabled, projects, openProjectId, archivedProjectIds, onNewChat, actions]
  );
}
