/**
 * What the composer's project tag says about the project the open chat belongs to (Swift
 * `ComposerProjectContext`): the facts the client already holds, each row leading to the home section
 * that edits it. Nothing here asks the runtime beyond the project's instructions.
 */

import type { ProjectHomeSection } from "../../application/project-home.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimTrailing } from "../../domain/char-trim.js";

/** A folder path in one spelling, so a chat's root and a project's agree on it. */
function sameRoot(a: string, b: string): boolean {
  const norm = (path: string): string => trimTrailing(path.replace(/\\/g, "/"), "/");
  return norm(a) === norm(b);
}

/**
 * The chat project the open chat sits in: the project its catalog row names, else the one whose
 * folder is the chat's; a real chat project, never the shared space and never a design. Null for a chat without one, an incognito chat and every surface but the Chat tab.
 */
export function composerTagProject(input: {
  offered: boolean;
  incognito: boolean;
  /** The project the catalog row of the open chat names (`listSessions` `projectId`). */
  projectId: string | null;
  workspaceRoot: string | null;
  projects: readonly ChatProjectSummary[];
}): ChatProjectSummary | null {
  if (!input.offered || input.incognito) return null;
  const { projectId, workspaceRoot } = input;
  return (
    input.projects.find(
      (project) =>
        !project.design &&
        project.isSharedChatSpace !== true &&
        (projectId !== null
          ? project.id === projectId
          : workspaceRoot !== null &&
            project.workspaceRoot !== undefined &&
            sameRoot(project.workspaceRoot, workspaceRoot))
    ) ?? null
  );
}

export interface ComposerProjectRow {
  id: "instructions" | "files" | "workingFolder" | "designSystem";
  title: string;
  /** Absent while nothing is set: the row then shows only its title. */
  value: string | undefined;
  /** The home section that edits it. */
  section: ProjectHomeSection;
}

/** The first line that says something. */
export function instructionsLine(instructions: string | null): string | undefined {
  const line = instructions
    ?.split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
  return line;
}

export function composerProjectRows(
  project: ChatProjectSummary,
  instructions: string | null
): ComposerProjectRow[] {
  const files = project.documentCount ?? 0;
  const paths = project.readOnlyPathCount ?? 0;
  const rows: ComposerProjectRow[] = [
    {
      id: "instructions",
      title: uiText("projectHome.section.instructions"),
      value: instructionsLine(instructions),
      section: "instructions"
    },
    {
      id: "files",
      title: uiText("projectHome.filesInContext"),
      value: files + paths > 0 ? uiText("projectHome.tag.filesLine", { files, paths }) : undefined,
      section: "sources"
    }
  ];
  if (project.workingFolder) {
    rows.push({
      id: "workingFolder",
      title: uiText("projectHome.workingFolder"),
      value: project.workingFolder.label,
      section: "general"
    });
  }
  const system = project.importedDesignSystem ?? project.designSystem;
  if (system) {
    rows.push({
      id: "designSystem",
      title: uiText("projectHome.tag.designSystem"),
      value: system,
      section: "general"
    });
  }
  return rows;
}
