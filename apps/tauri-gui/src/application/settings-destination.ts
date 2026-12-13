/**
 * Where the one Settings window is: an app-wide category, or a pane of the
 * open project (the sidebar's second group) — replica of Swift
 * `SettingsDestination.swift`. A concept decided at both levels is one
 * category whose page switches between "All projects" and "This project"
 * (`SETTINGS_PAIRS`); the project-level pane then has no row of its own.
 */

import { uiText } from "../i18n/ui-text.js";
import { customizePanes, type CustomizePaneId, type ProjectGroupSurface } from "./shell-modal.js";

export type SettingsDestination =
  | { kind: "app"; category: string }
  | { kind: "project"; pane: CustomizePaneId };

/** Which level of a paired concept a page shows. */
export type SettingsScope = "allProjects" | "thisProject";

/** Where the window opens: a page and, on a paired page, its segment. */
export interface SettingsLanding {
  destination: SettingsDestination;
  scope: SettingsScope;
}

export const DEFAULT_SETTINGS_LANDING: SettingsLanding = {
  destination: { kind: "app", category: "providers" },
  scope: "allProjects"
};

export const SETTINGS_PAIRS: ReadonlyArray<{ category: string; pane: CustomizePaneId }> = [
  { category: "shell", pane: "security" }
];

export function pairedPane(category: string): CustomizePaneId | null {
  return SETTINGS_PAIRS.find((pair) => pair.category === category)?.pane ?? null;
}

/** The pane a paired category's "This project" segment shows; null where the surface does not offer it. */
export function segmentPane(
  category: string,
  surface: ProjectGroupSurface
): CustomizePaneId | null {
  const pane = pairedPane(category);
  return pane && customizePanes(surface).some((entry) => entry.id === pane) ? pane : null;
}

export function pairedCategory(pane: CustomizePaneId): string | null {
  return SETTINGS_PAIRS.find((pair) => pair.pane === pane)?.category ?? null;
}

export function appLanding(category: string): SettingsLanding {
  return { destination: { kind: "app", category }, scope: "allProjects" };
}

/** A project pane lands on its own page, or on the "This project" segment of the category it is paired with. */
export function projectLanding(pane: CustomizePaneId): SettingsLanding {
  const category = pairedCategory(pane);
  return category
    ? { destination: { kind: "app", category }, scope: "thisProject" }
    : { destination: { kind: "project", pane }, scope: "thisProject" };
}

/**
 * The app page that speaks for the shared chat space on `pane`: skills, connectors, or memory & search
 * (also for the index). Null for a pane only a project has.
 */
export function sharedSpaceLanding(pane: CustomizePaneId): SettingsLanding | null {
  switch (pane) {
    case "skills":
      return appLanding("skills");
    case "mcp":
      return appLanding("connectors");
    case "memory":
    case "index":
      return appLanding("memory");
    default:
      return null;
  }
}

/** The panes the project group lists: the surface's panes without those folded into an app category. */
export function projectGroupPanes(surface: ProjectGroupSurface): CustomizePaneId[] {
  return customizePanes(surface)
    .map((entry) => entry.id)
    .filter((pane) => pairedCategory(pane) === null);
}

/** The "Customize" entry points: the group's first pane. */
export function firstProjectLanding(surface: ProjectGroupSurface): SettingsLanding | null {
  const first = projectGroupPanes(surface)[0];
  return first ? projectLanding(first) : null;
}

/**
 * What a surface switch leaves of a landing: a project pane the new surface
 * does not offer falls back to the app default.
 */
export function landingForSurface(
  landing: SettingsLanding,
  surface: ProjectGroupSurface
): SettingsLanding {
  const { destination } = landing;
  if (destination.kind === "app") {
    return segmentPane(destination.category, surface)
      ? landing
      : { ...landing, scope: "allProjects" };
  }
  return projectGroupPanes(surface).includes(destination.pane) ? landing : DEFAULT_SETTINGS_LANDING;
}

/** The sidebar group heading of the open project. */
export function projectGroupLabel(projectName: string | null): string {
  return projectName
    ? uiText("settings.projectGroup.group", { project: projectName })
    : uiText("settings.projectGroup.scopeThis");
}

/** The line that says which project a project-level page speaks for. */
export function projectScopeLine(projectName: string | null): string {
  return projectName
    ? uiText("settings.projectGroup.scopeProject", { project: projectName })
    : uiText("settings.projectGroup.scopeOpen");
}

/** The name the sidebar header shows: the open design, else the served project, else the workspace folder. */
export function settingsProjectName(names: {
  design: string | null | undefined;
  project: string | null | undefined;
  workspace: string | null | undefined;
}): string | null {
  return (
    [names.design, names.project, names.workspace].find((name) => name && name.length > 0) ?? null
  );
}

/** A destination as one string, for the compact picker's value. */
export function destinationKey(destination: SettingsDestination): string {
  return destination.kind === "app" ? `app:${destination.category}` : `project:${destination.pane}`;
}

export function destinationFromKey(key: string): SettingsDestination | null {
  const [kind, id] = key.split(":");
  if (!id) return null;
  if (kind === "app") return { kind: "app", category: id };
  if (kind === "project") return { kind: "project", pane: id as CustomizePaneId };
  return null;
}
