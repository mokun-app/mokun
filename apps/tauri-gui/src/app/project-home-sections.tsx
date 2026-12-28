/** The sections of a project home's Knowledge and Settings tabs: each is the existing pane or section body. */

import type { ReactNode } from "react";
import type { ProjectHomeSection } from "../application/project-home.js";
import type { KnowledgeIndexStatus } from "../domain/knowledge-index-presentation.js";
import { artifactKindIcon, artifactKindOf, artifactSizeLabel } from "../domain/artifact-kind.js";
import {
  libraryChatTitles,
  libraryEntryKey,
  libraryFileName,
  libraryOriginLine,
  isInContextEntry
} from "../features/library/library-model.js";
import { MemoryView } from "../features/memory/MemoryView.js";
import { ProjectMemoryLinks } from "../features/projects/ProjectMemoryLinks.js";
import { projectDeletable } from "../features/projects/project-rules.js";
import {
  IndexedFilesLink,
  InstructionsSection,
  MemoryOffNote,
  SourcesSection,
  type ContextFileRow
} from "../features/project-home/ProjectKnowledgeSections.js";
import {
  ArchiveProjectRow,
  DeleteProjectRow,
  GeneralSection
} from "../features/project-home/ProjectSettingsSections.js";
import { indexStatusLine } from "../features/project-home/project-home-model.js";
import { ProjectPaneBody } from "../features/settings/SettingsProjectGroup.js";
import { SettingsDangerZone } from "../features/settings/settings-controls.js";
import type { ProjectHomeHostInput } from "./ProjectHomeHost.js";
import type { useProjectHomeData } from "./use-project-home-data.js";
import type { useProjectPanes } from "./use-project-panes.js";

/**
 * The files In context, read from the files list's own store (the Files tab marks the same ones),
 * newest first; null until that list has answered.
 */
export function contextFileRows(library: ProjectHomeHostInput["library"]): ContextFileRow[] | null {
  const entries = library.listing?.entries;
  if (!entries) return null;
  const titles = libraryChatTitles(entries);
  return entries
    .filter(isInContextEntry)
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .map((entry) => ({
      key: libraryEntryKey(entry),
      name: libraryFileName(entry),
      subtitle: [artifactSizeLabel(entry.size), libraryOriginLine(entry, titles)]
        .filter(Boolean)
        .join(" · "),
      glyph: artifactKindIcon(artifactKindOf(entry.path)),
      onRemove: () => library.files.onSetInContext(entry, false)
    }));
}

export function knowledgeSection(
  section: ProjectHomeSection | undefined,
  input: ProjectHomeHostInput,
  data: ReturnType<typeof useProjectHomeData>,
  panes: ReturnType<typeof useProjectPanes>,
  indexStatus: KnowledgeIndexStatus | null,
  autoMemoryOff: boolean
): ReactNode {
  const { theme: mode, project } = input;
  const body = (node: ReactNode): ReactNode => (
    <ProjectPaneBody mode={mode} name={project.name} content={{ settings: node }} />
  );
  if (section === "sources") {
    return body(
      <>
        <SourcesSection
          mode={mode}
          contextFiles={contextFileRows(input.library)}
          readOnlyPaths={data.detail?.readOnlyPaths ?? []}
          indexLine={indexStatus ? indexStatusLine(indexStatus) : null}
          onAddDocument={data.addDocument}
          onAddPath={data.addPath}
          onRemovePath={data.removePath}
          onOpenSearchSettings={() => input.onSection("memorySearch")}
        />
        {indexStatus?.enabled ? panes.indexList : null}
      </>
    );
  }
  if (section === "memories") {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {autoMemoryOff ? (
          <div style={{ padding: "0 32px" }}>
            <MemoryOffNote mode={mode} onOpenSettings={() => input.onSection("memorySearch")} />
          </div>
        ) : null}
        <MemoryView key={project.id} mode={mode} actions={panes.actions.memoryActions} />
      </div>
    );
  }
  return body(
    <InstructionsSection
      mode={mode}
      value={data.drafts.instructions}
      onChange={(value) => data.drafts.edit("instructions", value)}
    />
  );
}

export function settingsSection(
  section: ProjectHomeSection | undefined,
  input: ProjectHomeHostInput,
  data: ReturnType<typeof useProjectHomeData>,
  panes: ReturnType<typeof useProjectPanes>,
  options: { indexStatus: KnowledgeIndexStatus | null; onDelete: () => void }
): ReactNode {
  const { theme: mode, project } = input;
  const { indexStatus } = options;
  const pane = (settings: ReactNode, resource?: ReactNode): ReactNode => (
    <ProjectPaneBody
      mode={mode}
      name={project.name}
      content={resource ? { settings, resource } : { settings }}
    />
  );
  switch (section) {
    case "mcp":
      return pane(panes.content.mcp?.settings, panes.content.mcp?.resource);
    case "skills":
      return pane(panes.content.skills?.settings, panes.content.skills?.resource);
    case "memorySearch":
      return pane(
        <>
          {panes.content.memory?.settings}
          <ProjectMemoryLinks
            mode={mode}
            projects={input.projects.filter(
              (other) => other.id !== project.id && !other.isSharedChatSpace
            )}
            linkedIds={data.detail?.memoryLinks ?? []}
            disabled={false}
            onToggle={data.toggleMemoryLink}
          />
          {panes.content.index?.settings}
          {indexStatus?.enabled ? (
            <IndexedFilesLink
              mode={mode}
              line={indexStatusLine(indexStatus)}
              onOpen={() => input.onSection("sources")}
            />
          ) : null}
        </>
      );
    case "shell":
      return pane(panes.content.security?.settings);
    default:
      return pane(
        <>
          <GeneralSection
            mode={mode}
            project={project}
            name={data.drafts.name}
            onName={(value) => data.drafts.edit("name", value)}
            onSelectIcon={data.selectIcon}
            onSelectColor={data.selectColor}
            onTogglePin={data.togglePinned}
            workingFolder={data.workingFolder}
            revealLabel={input.revealLabel}
            homeDir={input.homeDir}
            onLoadDesignSystems={input.commands.loadDesignSystems}
            onSelectDesignSystem={data.selectDesignSystem}
            onRevealFolder={() => input.chatTree?.onRevealStorage(project)}
            onCopyFolderPath={() => input.chatTree?.onCopyStoragePath(project)}
          />
          <SettingsDangerZone mode={mode}>
            <ArchiveProjectRow
              mode={mode}
              onArchive={
                input.chatTree ? () => void input.chatTree?.onArchiveProject(project) : undefined
              }
            />
            <DeleteProjectRow
              mode={mode}
              deletable={projectDeletable(project, input.projects)}
              onDelete={options.onDelete}
            />
          </SettingsDangerZone>
        </>
      );
  }
}
