/**
 * Destinations (Library and project homes in the Chat tab, Agents, Skills, Connectors and Archive in
 * Chat and Code) out of `App.tsx`: the page
 * on screen, the sidebar rows' wiring and the way back to the chat. Pure
 * transitions live in `application/chat-destination.ts`.
 */

import type { Dispatch, SetStateAction } from "react";
import { useMemo } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import {
  shellAgentsRequested,
  shellChatDestination,
  shellChatDestinationLeft,
  shellChatDestinationOpened,
  shellCodeHomeOpened,
  shellProjectHomeOpened,
  shellProjectHomeSectionSelected,
  shellProjectHomeTabSelected,
  type ChatDestination
} from "../application/chat-destination.js";
import type { ProjectHomeSection, ProjectHomeTab } from "../application/project-home.js";
import type { AgentPrefill } from "../domain/agent-editor.js";
import type { SidebarDestinations } from "../features/sessions/SidebarDestinationRows.js";

export interface ChatDestinationCommands {
  /** The page in the chat pane's place; null = the chat (always null outside the Chat tab). */
  destination: ChatDestination | null;
  /** A chat project's home, on a tab or a section of it; no chat is focused or created. */
  openProjectHome: (
    projectId: string,
    target?: { tab?: ProjectHomeTab; section?: ProjectHomeSection }
  ) => void;
  /** A code workspace's home (the Code tab), by its folder; no chat is focused or created. */
  openCodeHome: (
    root: string,
    target?: { tab?: ProjectHomeTab; section?: ProjectHomeSection }
  ) => void;
  selectHomeTab: (tab: ProjectHomeTab) => void;
  selectHomeSection: (section: ProjectHomeSection) => void;
  openLibrary: () => void;
  openAgents: () => void;
  /** The app's Skills page (every chat; a project's own skills are its home's section). */
  openSkills: () => void;
  /** The app's Connectors page, likewise. */
  openConnectors: () => void;
  /** The Archive page (the list's last row); the Design tab goes through `DestinationSurface.showArchive`. */
  openArchive: () => void;
  /** The Agents page on a new agent's editor, filled from a chat. */
  openAgentFromChat: (prefill: AgentPrefill) => void;
  /** The Agents page on an existing agent's editor; `showCheck` runs its readiness check on arrival. */
  openAgentEditor: (name: string, options?: { showCheck?: boolean }) => void;
  /** Back to the chat. */
  leave: () => void;
  /** Sidebar rows below "New chat". */
  sidebar: SidebarDestinations;
}

export function useChatDestination(
  shell: Pick<AppShellState, "surface" | "designTab" | "chatDestination">,
  setShell: Dispatch<SetStateAction<AppShellState>>
): ChatDestinationCommands {
  const destination = shellChatDestination(shell);
  return useMemo(() => {
    const openProjectHome: ChatDestinationCommands["openProjectHome"] = (projectId, target) =>
      setShell((prev) => shellProjectHomeOpened(prev, projectId, target));
    const openCodeHome: ChatDestinationCommands["openCodeHome"] = (root, target) =>
      setShell((prev) => shellCodeHomeOpened(prev, root, target));
    const selectHomeTab = (tab: ProjectHomeTab): void =>
      setShell((prev) => shellProjectHomeTabSelected(prev, tab));
    const selectHomeSection = (section: ProjectHomeSection): void =>
      setShell((prev) => shellProjectHomeSectionSelected(prev, section));
    const openLibrary = (): void => setShell((prev) => shellChatDestinationOpened(prev, "library"));
    const openAgents = (): void => setShell((prev) => shellChatDestinationOpened(prev, "agents"));
    const openSkills = (): void => setShell((prev) => shellChatDestinationOpened(prev, "skills"));
    const openConnectors = (): void =>
      setShell((prev) => shellChatDestinationOpened(prev, "connectors"));
    const openArchive = (): void => setShell((prev) => shellChatDestinationOpened(prev, "archive"));
    const openAgentFromChat = (prefill: AgentPrefill): void =>
      setShell((prev) => shellAgentsRequested(prev, { kind: "new", prefill }));
    const openAgentEditor = (name: string, options?: { showCheck?: boolean }): void =>
      setShell((prev) =>
        shellAgentsRequested(prev, {
          kind: "edit",
          name,
          ...(options?.showCheck ? { showCheck: true } : {})
        })
      );
    // A workspace's home is a home to the sidebar's rows.
    const sidebarPage =
      destination?.page === "codeHome" ? "projectHome" : (destination?.page ?? null);
    // The Code tab has no Library row.
    const sidebar: SidebarDestinations = {
      current: sidebarPage,
      ...(shell.surface === "code" ? {} : { onOpenLibrary: openLibrary }),
      onOpenAgents: openAgents,
      onOpenSkills: openSkills,
      onOpenConnectors: openConnectors
    };
    return {
      destination,
      openProjectHome,
      openCodeHome,
      selectHomeTab,
      selectHomeSection,
      openLibrary,
      openAgents,
      openSkills,
      openConnectors,
      openArchive,
      openAgentFromChat,
      openAgentEditor,
      leave: () => setShell((prev) => shellChatDestinationLeft(prev)),
      sidebar
    };
  }, [destination, setShell, shell.surface]);
}
