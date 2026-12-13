/**
 * The Settings window's project level — replica of
 * `SettingsView+ProjectGroup.swift`: the sidebar's second group (the open
 * project's panes), the "All projects | This project" switch of a paired
 * category, and a project pane's page body. A pane is its settings, optionally
 * above the pane's own resource list (memories, MCP servers, skills, docs)
 * which then fills and scrolls the rest.
 */

import type { JSX, ReactNode } from "react";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import type { CustomizePaneEntry, CustomizePaneId } from "../../application/shell-modal.js";
import {
  projectGroupLabel,
  projectLanding,
  projectScopeLine,
  type SettingsDestination,
  type SettingsLanding,
  type SettingsScope
} from "../../application/settings-destination.js";
import { uiText } from "../../i18n/ui-text.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { ShellModalSidebarGroupLabel, ShellModalSidebarRow } from "../shell/ShellModal.js";
import { SETTINGS_PAGE_MAX_WIDTH, SETTINGS_SECTION_GAP } from "./settings-metrics.js";

export interface ProjectPaneContent {
  settings: ReactNode;
  /** The pane's own list below the settings (Swift `hasResourceView`). */
  resource?: ReactNode;
}

/** What the window knows of the open project. */
export interface SettingsProjectModel {
  /** The name the sidebar header shows; null while no project is open. */
  name: string | null;
  /** Every pane the surface offers, the paired one included (search lands on it). */
  panes: readonly CustomizePaneEntry[];
  content: Partial<Record<CustomizePaneId, ProjectPaneContent>>;
  /**
   * Panes that live on the project's home instead of in this window (the Chat tab): search lists
   * their rows and "open" carries the pane there.
   */
  home?: { panes: readonly CustomizePaneId[]; onOpen: (pane: CustomizePaneId) => void } | undefined;
}

export function ProjectEmptyNote({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <p style={{ margin: 0, ...sizeStyle("body"), color: paletteFor(mode).inkMuted }}>
      {uiText("settings.projectGroup.empty")}
    </p>
  );
}

/** The group's panes; while searching only those with a hit. Without a project the heading stays with a note. */
export function ProjectGroupRows({
  mode,
  name,
  panes,
  destination,
  hitCounts,
  searching,
  onSelect
}: {
  mode: ThemeMode;
  name: string | null;
  panes: readonly CustomizePaneEntry[];
  destination: SettingsDestination;
  hitCounts: ReadonlyMap<CustomizePaneId, number>;
  searching: boolean;
  onSelect: (pane: CustomizePaneId) => void;
}): JSX.Element | null {
  if (panes.length === 0) return null;
  const shown = searching ? panes.filter((pane) => (hitCounts.get(pane.id) ?? 0) > 0) : panes;
  if (searching && shown.length === 0) return null;
  return (
    <>
      <ShellModalSidebarGroupLabel mode={mode} title={projectGroupLabel(name)} topInset={14} />
      {name === null ? (
        <span style={{ padding: "0 12px" }}>
          <ProjectEmptyNote mode={mode} />
        </span>
      ) : (
        shown.map((pane) => (
          <ShellModalSidebarRow
            key={pane.id}
            mode={mode}
            title={pane.title}
            glyph={pane.glyph}
            selected={destination.kind === "project" && destination.pane === pane.id}
            badgeCount={searching ? (hitCounts.get(pane.id) ?? 0) : 0}
            onSelect={() => onSelect(pane.id)}
          />
        ))
      )}
    </>
  );
}

/** "All projects" | "This project" at the top of a paired page. */
export function ScopeSwitch({
  mode,
  name,
  scope,
  onChange
}: {
  mode: ThemeMode;
  name: string | null;
  scope: SettingsScope;
  onChange: (scope: SettingsScope) => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", justifyContent: "flex-start" }}>
      <SegmentedControl
        mode={mode}
        scale="settings"
        label={uiText("settings.projectGroup.appliesTo")}
        value={scope}
        onChange={onChange}
        segments={[
          {
            value: "allProjects",
            title: uiText("settings.projectGroup.scopeAll"),
            label: uiText("settings.projectGroup.scopeAllHelp")
          },
          {
            value: "thisProject",
            title: uiText("settings.projectGroup.scopeThis"),
            label: projectScopeLine(name)
          }
        ]}
      />
    </div>
  );
}

/** A project pane's body: the settings above the pane's list, or the settings alone in the reading column. */
export function ProjectPaneBody({
  mode,
  name,
  content
}: {
  mode: ThemeMode;
  name: string | null;
  content: ProjectPaneContent | undefined;
}): JSX.Element {
  const inset = SHELL_MODAL_METRICS.contentInset;
  if (name === null) {
    return (
      <div style={{ padding: `4px ${inset}px 40px` }}>
        <ProjectEmptyNote mode={mode} />
      </div>
    );
  }
  if (content?.resource) {
    return (
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            // Full width: the card lines up with the resource list below it.
            padding: `0 ${inset}px 16px`
          }}
        >
          {content.settings}
        </div>
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          {content.resource}
        </div>
      </div>
    );
  }
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        padding: `4px ${inset}px 40px`
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: SETTINGS_SECTION_GAP,
          width: "100%",
          maxWidth: SETTINGS_PAGE_MAX_WIDTH
        }}
      >
        {content?.settings ?? null}
      </div>
    </div>
  );
}

/** The panes a search may land on: the window's own, and the ones that sit on the project's home. */
export function projectSearchPanes(project: SettingsProjectModel): CustomizePaneId[] {
  return [...project.panes.map((pane) => pane.id), ...(project.home?.panes ?? [])];
}

/** A pane of the window lands there; a pane of the home opens the home on it. */
export function openProjectPane(
  project: SettingsProjectModel,
  pane: CustomizePaneId,
  land: (landing: SettingsLanding) => void
): void {
  if (project.panes.some((entry) => entry.id === pane)) land(projectLanding(pane));
  else project.home?.onOpen(pane);
}
