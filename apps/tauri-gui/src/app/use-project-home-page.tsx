/**
 * A chat project's home as a destination page (`ProjectHomeHost`): its own library listing, the tree's
 * actions its menus use, and the way to open one of its chats. `page` is null unless the home is on screen.
 */

import { useMemo, type ReactNode } from "react";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { ChatDestination } from "../application/chat-destination.js";
import { withUnseenCompletions } from "../application/session-activity.js";
import { shellNewProjectSet } from "../application/shell-project-dialogs.js";
import { ProjectHomeGone, ProjectHomeHost } from "./ProjectHomeHost.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import { useChatTreeConfig } from "./use-chat-tree-config.js";
import { focusChatInProject, useLibraryCommands } from "./use-library-commands.js";
import type { DestinationSurfaceInput } from "./use-destination-surface.js";

export function useProjectHomePage(args: {
  input: DestinationSurfaceInput;
  destinations: ChatDestinationCommands;
  destination: ChatDestination | null;
  activeProjectId: string | null;
  openPath: (path: string, reveal?: boolean) => void;
}): ReactNode | null {
  const { input, destinations, destination, activeProjectId } = args;
  const { commands, openChatProject } = input;
  const homeProjectId = destination?.page === "projectHome" ? destination.projectId : undefined;
  const library = useLibraryCommands({
    chatStore: input.chatStore,
    view: input.view,
    active: homeProjectId !== undefined,
    listedProjectId: homeProjectId,
    activeProjectId,
    projects: commands.projects,
    setShell: input.setShell,
    selectSession: commands.selectSession,
    openChatProject,
    openCanvas: input.workbench.openCanvasArtifact,
    openPath: (path) => args.openPath(path),
    revealPath: (path) => args.openPath(path, true),
    revealLabel: input.revealLabel,
    loader: input.loader,
    leave: destinations.leave,
    grants: input.grants
  });
  const chatProjects = useMemo(
    () => commands.projects.filter((project) => !project.design),
    [commands.projects]
  );
  const chatTree = useChatTreeConfig(
    {
      commands,
      chatDestination: destinations,
      workspaceRoot: input.workspaceRoot,
      onOpenWorkspace: openChatProject,
      onDismissModal: input.dialogs.dismissModal,
      onNewProject: () => input.setShell((prev) => shellNewProjectSet(prev, true))
    },
    chatProjects,
    homeProjectId !== undefined
  );
  const activity = useMemo(
    () =>
      withUnseenCompletions(
        input.view.sessionActivity,
        input.view.stream.scalars.unseenCompletions
      ),
    [input.view.sessionActivity, input.view.stream.scalars.unseenCompletions]
  );
  if (destination?.page !== "projectHome") return null;
  const project: ChatProjectSummary | undefined = commands.projects.find(
    (entry) => entry.id === destination.projectId
  );
  // A project that is gone (deleted here or elsewhere) has no home: back to the chat.
  if (!project || project.design || project.isSharedChatSpace) {
    return <ProjectHomeGone leave={destinations.leave} />;
  }
  return (
    <ProjectHomeHost
      theme={input.theme}
      project={project}
      projects={chatProjects}
      tab={destination.tab}
      sectionMemory={input.shell.projectHomeSections}
      sessions={commands.sessions.sessions}
      activity={activity}
      chatStore={input.chatStore}
      commands={commands}
      grants={input.grants}
      chatTree={chatTree}
      library={library}
      env={input.dialogs.projectPaneEnv}
      revealLabel={input.revealLabel ?? ""}
      homeDir={input.dialogs.projectPaneEnv.customize.homeDir}
      startComposer={input.startComposer}
      onTab={destinations.selectHomeTab}
      onSection={destinations.selectHomeSection}
      onOpenChat={(sessionId) =>
        void focusChatInProject(
          {
            chatStore: input.chatStore,
            activeProjectId,
            projects: commands.projects,
            selectSession: commands.selectSession,
            openChatProject,
            leave: destinations.leave
          },
          sessionId,
          project.id
        )
      }
    />
  );
}
