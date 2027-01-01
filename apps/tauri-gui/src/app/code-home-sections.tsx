/** The sections of a code workspace's home: the Knowledge and Settings panes of the runtime in front. */

import type { ReactNode } from "react";
import type { ProjectHomeSection } from "../application/project-home.js";
import { uiText } from "../i18n/ui-text.js";
import { CodeInstructionsSection } from "../features/project-home/CodeHomeParts.js";
import {
  IndexedFilesLink,
  IndexLine,
  MemoryOffNote
} from "../features/project-home/ProjectKnowledgeSections.js";
import { ProjectFolderRow } from "../features/project-home/ProjectSettingsSections.js";
import { MemoryView, type MemoryActions } from "../features/memory/MemoryView.js";
import { indexStatusLine } from "../features/project-home/project-home-model.js";
import { SettingsPaneCard } from "../ui/primitives/SettingsPaneCard.js";
import { ProjectPaneBody } from "../features/settings/SettingsProjectGroup.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { CustomizeSurface } from "./use-customize-surface.js";
import type { ProjectHomeFacts } from "./use-project-home-facts.js";

export interface CodeSectionEnv {
  mode: ThemeMode;
  name: string;
  instructionFile: string | undefined;
  instructionExcerpt: { text: string; isCut: boolean } | null;
  revealLabel: string;
  customize: Pick<CustomizeSurface, "content" | "indexList">;
  /** Its index status is null until the runtime in front has answered. */
  facts: Pick<ProjectHomeFacts, "indexStatus" | "autoMemoryOff">;
  memoryActions: MemoryActions;
  onOpenInstructionFile: () => void;
  onCreateInstructionFile: (() => void) | undefined;
  onReveal: () => void;
  onCopyPath: () => void;
  onSection: (section: ProjectHomeSection) => void;
}

/** Sections that need the workspace's runtime; General and Instructions are the folder itself. */
export function codeSectionNeedsRuntime(section: ProjectHomeSection | undefined): boolean {
  return section !== "general" && section !== "instructions";
}

export function codeKnowledgeSection(
  section: ProjectHomeSection | undefined,
  env: CodeSectionEnv
): ReactNode {
  const { mode } = env;
  if (section === "sources") {
    return (
      <ProjectPaneBody
        mode={mode}
        name={env.name}
        content={{
          settings: (
            <>
              <IndexLine
                mode={mode}
                line={env.facts.indexStatus ? indexStatusLine(env.facts.indexStatus) : null}
                onOpenSettings={() => env.onSection("memorySearch")}
              />
              {env.facts.indexStatus?.enabled ? env.customize.indexList : null}
            </>
          )
        }}
      />
    );
  }
  if (section === "memories") {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {env.facts.autoMemoryOff ? (
          <div style={{ padding: "0 32px" }}>
            <MemoryOffNote mode={mode} onOpenSettings={() => env.onSection("memorySearch")} />
          </div>
        ) : null}
        <MemoryView mode={mode} actions={env.memoryActions} />
      </div>
    );
  }
  return (
    <ProjectPaneBody
      mode={mode}
      name={env.name}
      content={{
        settings: (
          <CodeInstructionsSection
            mode={mode}
            file={env.instructionFile}
            excerpt={env.instructionExcerpt}
            onOpen={env.onOpenInstructionFile}
            onCreate={env.onCreateInstructionFile}
          />
        )
      }}
    />
  );
}

export function codeSettingsSection(
  section: ProjectHomeSection | undefined,
  env: CodeSectionEnv
): ReactNode {
  const { mode, name } = env;
  const customize = env.customize.content;
  const pane = (settings: ReactNode, resource?: ReactNode): ReactNode => (
    <ProjectPaneBody
      mode={mode}
      name={name}
      content={resource ? { settings, resource } : { settings }}
    />
  );
  switch (section) {
    case "mcp":
      return pane(customize.mcp?.settings, customize.mcp?.resource);
    case "skills":
      return pane(customize.skills?.settings, customize.skills?.resource);
    case "memorySearch":
      return pane(
        <>
          {customize.memory?.settings}
          {customize.index?.settings}
          {env.facts.indexStatus?.enabled ? (
            <IndexedFilesLink
              mode={mode}
              line={indexStatusLine(env.facts.indexStatus)}
              onOpen={() => env.onSection("sources")}
            />
          ) : null}
          {customize.docsync?.settings}
        </>
      );
    case "hooks":
      return pane(customize.hooks?.settings);
    case "shell":
      return pane(customize.security?.settings);
    default:
      return pane(
        <SettingsPaneCard mode={mode} title={uiText("projectHome.section.general")}>
          <ProjectFolderRow
            mode={mode}
            revealLabel={env.revealLabel}
            onReveal={env.onReveal}
            onCopy={env.onCopyPath}
          />
        </SettingsPaneCard>
      );
  }
}
