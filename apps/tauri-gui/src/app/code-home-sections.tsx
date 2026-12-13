/** The sections of a code workspace's home: the Knowledge and Settings panes of the runtime in front. */

import type { ReactNode } from "react";
import type { ProjectHomeSection } from "../application/project-home.js";
import { uiText } from "../i18n/ui-text.js";
import { CodeInstructionsSection } from "../features/project-home/CodeHomeParts.js";
import { MemoryOffNote } from "../features/project-home/ProjectKnowledgeSections.js";
import { StorageSection } from "../features/project-home/ProjectSettingsSections.js";
import { MemoryView, type MemoryActions } from "../features/memory/MemoryView.js";
import { ProjectPaneBody } from "../features/settings/SettingsProjectGroup.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { CustomizeSurface } from "./use-customize-surface.js";

export interface CodeSectionEnv {
  mode: ThemeMode;
  name: string;
  instructionFile: string | undefined;
  instructionExcerpt: { text: string; isCut: boolean } | null;
  revealLabel: string;
  customize: CustomizeSurface["content"];
  memoryActions: MemoryActions;
  autoMemoryOff: boolean;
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
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {env.customize.index?.resource}
      </div>
    );
  }
  if (section === "memories") {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {env.autoMemoryOff ? (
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
  const { mode, name, customize } = env;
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
        </>,
        customize.index?.resource
      );
    case "subAgents":
      return pane(customize.subAgents?.settings);
    case "shell":
      return pane(customize.security?.settings);
    case "docsync":
      return pane(customize.docsync?.settings, customize.docsync?.resource);
    default:
      return pane(
        <StorageSection
          mode={mode}
          title={uiText("projectHome.section.general")}
          revealLabel={env.revealLabel}
          onReveal={env.onReveal}
          onCopy={env.onCopyPath}
        />
      );
  }
}
