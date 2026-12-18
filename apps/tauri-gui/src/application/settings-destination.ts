/**
 * Where the one Settings window is: an app-wide category, or a pane of the
 * open design (the sidebar's second group, the Design tab only) — replica of
 * Swift `SettingsDestination.swift`. A chat project's or code workspace's
 * settings are its home's Settings tab, not this window.
 */

import { uiText } from "../i18n/ui-text.js";
import { CHAT_PANES, type CustomizePaneId, type ProjectGroupSurface } from "./shell-modal.js";

export type SettingsDestination =
  | { kind: "app"; category: string }
  | { kind: "project"; pane: CustomizePaneId };

/** Where the window opens. */
export interface SettingsLanding {
  destination: SettingsDestination;
}

export const DEFAULT_SETTINGS_LANDING: SettingsLanding = {
  destination: { kind: "app", category: "providers" }
};

export function appLanding(category: string): SettingsLanding {
  return { destination: { kind: "app", category } };
}

/** A project pane lands on its own page; Security has none and lands on the app's Shell page. */
export function projectLanding(pane: CustomizePaneId): SettingsLanding {
  return pane === "security" ? appLanding("shell") : { destination: { kind: "project", pane } };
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

/** The panes the project group lists: the open design's, on the Design tab only. */
export function projectGroupPanes(surface: ProjectGroupSurface): readonly CustomizePaneId[] {
  return surface === "design" ? CHAT_PANES : [];
}

/** The "Customize" entry point's landing: the group's first pane; null where the window has no group. */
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
  return destination.kind === "app" || projectGroupPanes(surface).includes(destination.pane)
    ? landing
    : DEFAULT_SETTINGS_LANDING;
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
