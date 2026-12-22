/**
 * The start screen's Recent list (Swift `WelcomeRecentEntry.merged`): code
 * folders from the native recent-workspaces store and chat / design projects
 * from the runtime's chat project index, newest first.
 */

import type { ChatRuntimeLaunch } from "../../application/welcome-launch.js";
import type { WelcomeRecentSpace } from "./WelcomeRecentSpaceRow.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimTrailing } from "../../domain/char-trim.js";

export type WelcomeRecentKind = "folder" | "chat" | "design";

/** Glyph ids as `SurfaceModeSwitcher` uses them; projects name their tab instead of a path. */
const KIND_PRESENTATION: Readonly<
  Record<WelcomeRecentKind, { glyph: "folder" | "chats" | "palette"; label?: string }>
> = {
  folder: { glyph: "folder" },
  chat: { glyph: "chats", label: uiText("welcome.spaces.chat.label") },
  design: { glyph: "palette", label: uiText("welcome.spaces.design.label") }
};

export function recentKindPresentation(kind: WelcomeRecentKind): {
  glyph: "folder" | "chats" | "palette";
  label?: string;
} {
  return KIND_PRESENTATION[kind];
}

/** One chat project index record as the start screen reads it (both stamps ms epoch). */
export interface WelcomeProjectRecord {
  id: string;
  name: string;
  rootPath?: string | undefined;
  updatedAt: number;
  lastViewedAt?: number | null | undefined;
  isDesign: boolean;
}

export const WELCOME_RECENT_LIMIT = 6;

function normalizedPath(path: string): string {
  return trimTrailing(path.replace(/\\/g, "/"), "/");
}

/**
 * Folders and projects merged newest first. A project's date is when it was
 * last opened, else last edited; one with neither stays out. A folder that is
 * a project's own folder (the shared Chat Workspace the chat start leases) is
 * listed as that project — opening it as a code folder would be wrong.
 */
export function mergeWelcomeRecents(
  folders: ReadonlyArray<WelcomeRecentSpace>,
  projects: ReadonlyArray<WelcomeProjectRecord>,
  limit: number = WELCOME_RECENT_LIMIT
): WelcomeRecentSpace[] {
  const projectRoots = new Set(
    projects.flatMap((project) => (project.rootPath ? [normalizedPath(project.rootPath)] : []))
  );
  const folderRows = folders
    .filter((folder) => !projectRoots.has(normalizedPath(folder.path)))
    .map((folder): WelcomeRecentSpace => ({ ...folder, kind: "folder" }));
  const projectRows = projects.flatMap((project): WelcomeRecentSpace[] => {
    const stamp = project.lastViewedAt ?? project.updatedAt;
    if (!(stamp > 0)) return [];
    return [
      {
        id: `project:${project.id}`,
        name: project.name,
        path: project.rootPath ?? "",
        lastOpened: stamp,
        kind: project.isDesign ? "design" : "chat",
        projectId: project.id,
        ...(project.rootPath ? { projectRoot: project.rootPath } : {})
      }
    ];
  });
  return [...folderRows, ...projectRows]
    .sort((left, right) => right.lastOpened - left.lastOpened)
    .slice(0, limit);
}

/**
 * The tab and project a project row opens (Swift `WelcomeView.launchProject`);
 * null for a folder row, which opens through its native lease instead.
 */
export function welcomeLaunchOf(space: WelcomeRecentSpace): ChatRuntimeLaunch | null {
  switch (space.kind ?? "folder") {
    case "design":
      return { surface: "design", designProjectId: space.projectId };
    case "chat":
      return { surface: "chat", chatProjectRoot: space.projectRoot };
    default:
      return null;
  }
}
