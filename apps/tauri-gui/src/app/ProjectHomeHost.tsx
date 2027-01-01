/**
 * A chat project's home in the main area (Swift `ProjectHomePage`): the frame and the four tabs over the
 * project's data. The home reads its project by name — its chats from the all-projects catalog, its
 * panes through a port that names the project (`use-project-panes.tsx`) — so opening it focuses and
 * creates no chat. Everything edited here saves as it is edited (`use-project-home-data.ts`).
 */

import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  projectHomeTabLabel,
  sectionOf,
  sectionsOfTab,
  type ProjectHomeSection,
  type ProjectHomeSections,
  type ProjectHomeTab
} from "../application/project-home.js";
import type { SessionActivityMap } from "../application/session-activity.js";
import type { ChatProjectSummary, SessionSummary } from "../application/session-store.js";
import { formatLocale } from "../domain/ui-locale.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import type { StartComposerPort } from "../features/chat/StartComposer.js";
import { LibraryBody } from "../features/library/LibraryPage.js";
import { ProjectHomeChatsTab } from "../features/project-home/ProjectHomeChatsTab.js";
import { ProjectHomePage } from "../features/project-home/ProjectHomePage.js";
import {
  ProjectHomeSectionPage,
  type SectionEntry
} from "../features/project-home/ProjectHomeSectionPage.js";
import {
  chatFileCounts,
  projectChats,
  projectGlance
} from "../features/project-home/project-home-model.js";
import { useChatProjectActions } from "../features/sessions/ChatProjectActions.js";
import type { ChatTreeConfig } from "../features/sessions/ChatProjectTree.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { ProjectDeleteDialog } from "../features/projects/ProjectDeleteDialog.js";
import type { LibraryCommands } from "./use-library-commands.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ProjectGrantActions } from "./project-grant-actions.js";
import { useProjectChatRows } from "./use-project-chat-rows.js";
import { knowledgeSection, settingsSection } from "./project-home-sections.js";
import { useProjectHomeFacts } from "./use-project-home-facts.js";
import { useProjectHomeData } from "./use-project-home-data.js";
import { useProjectPanes, type ProjectPaneEnv } from "./use-project-panes.js";

export interface ProjectHomeHostInput {
  theme: ThemeMode;
  project: ChatProjectSummary;
  /** Every chat project (designs left out): the delete guard, the memory links. */
  projects: ChatProjectSummary[];
  tab: ProjectHomeTab;
  sectionMemory: ProjectHomeSections;
  sessions: readonly SessionSummary[];
  activity: SessionActivityMap;
  chatStore: ChatStore;
  commands: AppCommands;
  grants: ProjectGrantActions;
  chatTree: ChatTreeConfig | undefined;
  /** The project's own library listing (the Files tab and the overview). */
  library: LibraryCommands;
  env: ProjectPaneEnv;
  revealLabel: string;
  /** Native home directory, to abbreviate the storage path. */
  homeDir: string;
  /** The chat composer's model, thinking and add-menu wiring, for the start composer. */
  startComposer: StartComposerPort;
  onTab: (tab: ProjectHomeTab) => void;
  onSection: (section: ProjectHomeSection) => void;
  /** Opens a chat of this project (switching the served project when it is another's). */
  onOpenChat: (sessionId: string) => void;
}

const SECTION_GLYPH: Readonly<Record<ProjectHomeSection, string>> = {
  instructions: "text-align-left",
  sources: "magnifying-glass",
  memories: "brain",
  general: "gear",
  mcp: "plug",
  skills: "book-open",
  memorySearch: "magnifying-glass",
  hooks: "lightning",
  shell: "shield-check"
};

/** The section list of `tab`'s page, marked where the project decides something itself. */
export function sectionEntries(
  tab: ProjectHomeTab,
  own: ReadonlySet<ProjectHomeSection>,
  kind: "chat" | "code"
): SectionEntry[] {
  return sectionsOfTab(tab, kind).map((id) => ({
    id,
    title: uiText(`projectHome.section.${id}`),
    glyph: SECTION_GLYPH[id],
    marked: own.has(id)
  }));
}

export function ProjectHomeHost(input: ProjectHomeHostInput): JSX.Element {
  const { theme: mode, project, tab, chatTree, commands } = input;
  const data = useProjectHomeData({
    project,
    commands: input.commands,
    grants: input.grants,
    chatStore: input.chatStore
  });
  const panes = useProjectPanes(input.env, input.chatStore, project, "project");
  const section = sectionOf(input.sectionMemory, project.id, tab);

  // Leaving a section, a tab or the home writes what is edited at once.
  const flush = useRef(data.drafts.flush);
  flush.current = data.drafts.flush;
  useEffect(() => () => void flush.current(), [tab, section]);

  const chats = useMemo(
    () => projectChats(input.sessions, project.id),
    [input.sessions, project.id]
  );
  const { indexStatus, memoryCount, autoMemoryOff } = useProjectHomeFacts(
    panes,
    `${project.updatedAt}:${tab}:${panes.settingsVersion}`
  );

  const rows = useProjectChatRows({
    mode,
    commands,
    chatTree,
    sessions: input.sessions,
    activity: input.activity
  });
  const projectActions = useChatProjectActions(mode, chatTree, { settings: false });
  const [deleting, setDeleting] = useState(false);
  const onDelete = (): void => setDeleting(true);

  const glance = projectGlance({
    project,
    instructions: data.drafts.instructions,
    memoryCount,
    indexStatus,
    libraryEntries: input.library.listing?.entries ?? [],
    homeDir: input.homeDir
  });
  const fileCounts = useMemo(
    () => chatFileCounts(input.library.listing?.entries ?? []),
    [input.library.listing]
  );
  const tabLabel = (entry: ProjectHomeTab): string =>
    projectHomeTabLabel(
      entry,
      uiText(`projectHome.tab.${entry}`),
      { chats: chats.length, files: glance.fileCount },
      (count) => count.toLocaleString(formatLocale)
    );

  const openSection = (target: ProjectHomeSection): void => input.onSection(target);
  const content = ((): ReactNode => {
    if (tab === "chats") {
      return (
        <ProjectHomeChatsTab
          mode={mode}
          project={project}
          chats={chats}
          activity={input.activity}
          glance={glance}
          fileCounts={fileCounts}
          renamingId={rows.renamingId}
          composer={input.startComposer}
          onStartChat={(request) => chatTree?.onStartChatIn(project, request) ?? Promise.resolve()}
          onOpenChat={input.onOpenChat}
          onChatMenu={rows.openMenu}
          onRename={rows.rename}
          onCancelRename={rows.cancelRename}
          glanceActions={{
            onEditInstructions: () => openSection("instructions"),
            onShowFiles: () => input.onTab("files"),
            onAddWorkingFolder: () => openSection("general"),
            onAddReadOnlyFolder: () => openSection("sources")
          }}
        />
      );
    }
    if (tab === "files") return <LibraryBody mode={mode} {...input.library} allCountInTab />;
    return (
      <ProjectHomeSectionPage
        mode={mode}
        label={uiText(`projectHome.tab.${tab}`)}
        sections={sectionEntries(tab, panes.ownSections, "chat")}
        selection={section ?? "instructions"}
        onSelect={openSection}
      >
        {tab === "knowledge"
          ? knowledgeSection(section, input, data, panes, indexStatus, autoMemoryOff)
          : settingsSection(section, input, data, panes, { indexStatus, onDelete })}
      </ProjectHomeSectionPage>
    );
  })();

  return (
    <>
      <ProjectHomePage
        mode={mode}
        project={project}
        tab={tab}
        tabLabel={tabLabel}
        onTab={input.onTab}
        onActions={(at) => projectActions.open(project, at.x, at.y)}
        onNewChat={() => chatTree?.onNewChatIn(project)}
        fillsHeight={tab === "knowledge" || tab === "settings"}
      >
        {content}
      </ProjectHomePage>
      {projectActions.layer}
      {rows.layer}
      {deleting && chatTree ? (
        <DeleteProjectDialog
          mode={mode}
          project={project}
          onDelete={chatTree.onDeleteProject}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  );
}

/** The confirm of "Delete project": the app deletes, the dialog asks and words a failure. */
function DeleteProjectDialog(props: {
  mode: ThemeMode;
  project: ChatProjectSummary;
  onDelete: (project: ChatProjectSummary) => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  return (
    <ProjectDeleteDialog
      mode={props.mode}
      name={props.project.name}
      busy={busy}
      onCancel={props.onClose}
      onConfirm={() => {
        setBusy(true);
        void props
          .onDelete(props.project)
          .catch((error: unknown) =>
            showToast(
              uiText("projects.page.deleteIncomplete", { error: unknownErrorMessage(error) }),
              { isError: true }
            )
          )
          .finally(props.onClose);
      }}
    />
  );
}

/** The home of a project that no longer exists: back to the chat. */
export function ProjectHomeGone({ leave }: { leave: () => void }): null {
  useEffect(() => {
    leave();
  }, [leave]);
  return null;
}
