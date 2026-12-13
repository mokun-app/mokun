/**
 * The Archive page's wiring for `useDestinationSurface`: the tab switch the
 * Design tab needs before the page can show, the chat routing it shares with
 * the palette, and the page's own IO (`useArchiveCommands`).
 */

import { useCallback } from "react";
import { APP_SHORTCUTS, shortcutLabel } from "../application/app-menu-model.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { SearchScope } from "../features/search/search-palette-model.js";
import type { AppCommands } from "./use-app-commands.js";
import { useArchiveCommands, type ArchiveCommands } from "./use-archive-commands.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import { openChatContext } from "./use-search-palette.js";
import { useToChatTab } from "./use-to-chat-tab.js";

type ChatContextInput = Parameters<typeof openChatContext>[0];

export interface ArchiveSurfaceInput {
  context: Omit<ChatContextInput, "toChatTab" | "destinations" | "commands"> & {
    commands: Pick<
      AppCommands,
      | "projects"
      | "archivedProjects"
      | "selectSession"
      | "sessions"
      | "setSessionArchived"
      | "deleteSession"
      | "updateProject"
      | "deleteProject"
      | "refreshSessions"
    >;
  };
  destinations: ChatDestinationCommands;
  setShell: Parameters<typeof useToChatTab>[0]["setShell"];
  workspaceRoot: string;
  active: boolean;
  platform: DesktopPlatform | undefined;
  /** Opens the palette on a scope (the page's "Search archive"). */
  openSearch: (scope: SearchScope) => void;
}

export interface ArchiveSurface {
  archive: ArchiveCommands;
  /** Opens the Archive page; from the Design tab the Chat tab comes first. */
  showArchive: () => void;
  toChatTab: () => void;
}

export function useArchiveSurface(input: ArchiveSurfaceInput): ArchiveSurface {
  const { context, destinations } = input;
  const toChatTab = useToChatTab({
    shell: context.shell,
    setShell: input.setShell,
    view: context.view,
    workspaceRoot: input.workspaceRoot,
    projects: context.commands.projects
  });
  // A page of the Chat and the Code tab; only the Design tab switches.
  const surfaceKind = context.shell.surface;
  const showArchive = useCallback((): void => {
    if (surfaceKind !== "code") toChatTab();
    destinations.openArchive();
  }, [surfaceKind, toChatTab, destinations]);
  const archive = useArchiveCommands({
    chatStore: context.chatStore,
    view: context.view,
    active: input.active,
    sessions: context.commands.sessions.sessions,
    setSessionArchived: context.commands.setSessionArchived,
    deleteSession: context.commands.deleteSession,
    archivedProjects: context.commands.archivedProjects,
    restoreProject: async (project) => {
      await context.commands.updateProject({ id: project.id, archived: false });
      await context.commands.refreshSessions();
    },
    deleteProject: async (project) => {
      if (!project.workspaceRoot) return;
      await context.commands.deleteProject(project.id, project.workspaceRoot);
      await context.commands.refreshSessions();
    },
    openContext: () => openChatContext({ ...context, destinations, toChatTab }),
    searchArchive: () => input.openSearch("archived"),
    shortcutLabel: shortcutLabel(APP_SHORTCUTS.searchEverything, input.platform ?? "macos")
  });
  return { archive, showArchive, toChatTab };
}
