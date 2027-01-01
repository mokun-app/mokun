/**
 * A chat project's home: its four tabs, the sections of the two that hold a section list, and the
 * section each project's tab was left on (kept while the app runs, never persisted). Swift twin:
 * `ProjectHomeSection.swift` / `ProjectHomeNavigation.swift`. Pure; the shell holds the state.
 */

import type { CustomizePaneId } from "./shell-modal.js";

export type ProjectHomeTab = "chats" | "files" | "changes" | "knowledge" | "settings";

export const PROJECT_HOME_TABS: readonly ProjectHomeTab[] = [
  "chats",
  "files",
  "knowledge",
  "settings"
];

/** A code workspace's home: its Changes stand where a chat project has its Files. */
export const CODE_HOME_TABS: readonly ProjectHomeTab[] = [
  "chats",
  "changes",
  "knowledge",
  "settings"
];

export type ProjectHomeSection =
  | "instructions"
  | "sources"
  | "memories"
  | "general"
  | "mcp"
  | "skills"
  | "hooks"
  | "memorySearch"
  | "shell";

const SECTIONS: Readonly<Record<ProjectHomeTab, readonly ProjectHomeSection[]>> = {
  chats: [],
  files: [],
  changes: [],
  knowledge: ["instructions", "sources", "memories"],
  settings: ["general", "mcp", "skills", "hooks", "memorySearch", "shell"]
};

/** The sections `tab`'s left list offers; empty for the tabs that are one page. Only a code project has hooks. */
export function sectionsOfTab(
  tab: ProjectHomeTab,
  kind: "chat" | "code"
): readonly ProjectHomeSection[] {
  return kind === "code" ? SECTIONS[tab] : SECTIONS[tab].filter((section) => section !== "hooks");
}

export function tabOfSection(section: ProjectHomeSection): ProjectHomeTab {
  return PROJECT_HOME_TABS.find((tab) => SECTIONS[tab].includes(section)) ?? "settings";
}

/** Section of each (project, tab) the user chose. */
export type ProjectHomeSections = Readonly<Record<string, ProjectHomeSection>>;

const keyOf = (projectId: string, tab: ProjectHomeTab): string => `${projectId}\u0000${tab}`;

/** The remembered section of `tab`, else its first; undefined for a tab without sections. */
export function sectionOf(
  memory: ProjectHomeSections,
  projectId: string,
  tab: ProjectHomeTab
): ProjectHomeSection | undefined {
  return memory[keyOf(projectId, tab)] ?? SECTIONS[tab][0];
}

export function sectionSelected(
  memory: ProjectHomeSections,
  projectId: string,
  section: ProjectHomeSection
): ProjectHomeSections {
  const key = keyOf(projectId, tabOfSection(section));
  return memory[key] === section ? memory : { ...memory, [key]: section };
}

/** The section that holds a project pane; no pane (the "Project Settings…" entry) lands on General. */
export function sectionForPane(pane: CustomizePaneId | null): ProjectHomeSection {
  switch (pane) {
    case "memory":
    case "index":
    case "docsync":
      return "memorySearch";
    case "mcp":
      return "mcp";
    case "skills":
      return "skills";
    case "hooks":
      return "hooks";
    case "security":
      return "shell";
    default:
      return "general";
  }
}

/** The switches each section holds; a project that decides one itself marks the section. */
const SECTION_SWITCHES: Partial<Record<ProjectHomeSection, readonly string[]>> = {
  mcp: ["mcpEnabled"],
  skills: ["skillsEnabled"],
  memorySearch: ["autoMemoryEnabled", "projectKnowledgeEnabled", "projectRerankerEnabled"],
  shell: [
    "shellAutoApprove",
    "shellOsSandboxMode",
    "shellSandboxFullNetwork",
    "shellSandboxLocalServers"
  ]
};

/** The sections in which the project decides something itself: a switch, or an entry of the app's lists. */
export function ownSections(
  ownKeys: ReadonlySet<string> | undefined,
  ownListings: { skills: boolean; mcp: boolean }
): ReadonlySet<ProjectHomeSection> {
  const own = SECTIONS.settings.filter((section) =>
    (SECTION_SWITCHES[section] ?? []).some((key) => ownKeys?.has(key))
  );
  return new Set([
    ...own,
    ...(ownListings.mcp ? (["mcp"] as const) : []),
    ...(ownListings.skills ? (["skills"] as const) : [])
  ]);
}

/** The tab control's label: Chats and Files carry how many they hold, unless none. */
export function projectHomeTabLabel(
  tab: ProjectHomeTab,
  title: string,
  counts: { chats: number; files: number },
  format: (count: number) => string
): string {
  const count = tab === "chats" ? counts.chats : tab === "files" ? counts.files : 0;
  return count > 0 ? `${title} ${format(count)}` : title;
}
