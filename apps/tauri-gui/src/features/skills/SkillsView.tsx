/**
 * Skill registry management — layout replica of `SkillsView.swift`: one
 * scroll column (32 pt side inset, 18 pt spacing) of panel switcher +
 * refresh, the import row, search field and `SkillCard`s. The title lives in
 * the shell modal header.
 * Swift strokes sit half outside each frame; CSS borders sit inside, so boxes
 * carry +2 px and the stack spacing drops to 16 to keep every edge in place.
 */

import type { JSX } from "react";
import { SearchField } from "../../ui/primitives/TextField.js";
import { useState } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useConfirmAlert, type ConfirmRequest } from "../../ui/primitives/AlertDialog.js";
import { SkillRegistryBrowse, type RegistryActions } from "./SkillRegistryBrowse.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { SkillCard } from "./SkillCard.js";
import { SkillImportPanel } from "./SkillImportPanel.js";
import { SkillDetailView } from "./SkillDetailView.js";
import { ClaudePluginsPanel, type PluginCall } from "./ClaudePluginsPanel.js";
import { useInstalledSkills } from "./use-installed-skills.js";
import type { SkillActions, SkillEntry, SkillImportResult } from "./skill-model.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

/** Swift `SkillsPanelSwitcher` (MokunModeSwitcher pill style). */
type SkillsPanel = "installed" | "browse" | "plugins";

function SkillsPanelSwitcher({
  mode,
  panel,
  withPlugins,
  onSelect
}: {
  mode: ThemeMode;
  panel: SkillsPanel;
  withPlugins: boolean;
  onSelect: (panel: SkillsPanel) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const items = [
    ["installed", uiText("skills.panel.installed"), "book", uiText("skills.panel.installedHelp")],
    ["browse", uiText("skills.panel.browse"), "storefront", uiText("skills.panel.browseHelp")],
    ...(withPlugins
      ? ([
          [
            "plugins",
            uiText("skills.panel.plugins"),
            "puzzle-piece",
            uiText("skills.panel.pluginsHelp")
          ]
        ] as const)
      : [])
  ] as const;
  return (
    <div
      role="group"
      aria-label={uiText("skills.panel.label")}
      style={{
        display: "flex",
        gap: 4,
        padding: 4,
        borderRadius: radii.pill,
        background: withAlpha(palette.chromeRaised, 0.88),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`,
        boxShadow: `0 4px 10px ${withAlpha(palette.shadowInk, 0.04)}`,
        flexShrink: 0
      }}
    >
      {items.map(([id, label, glyph, help]) => {
        const selected = panel === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={selected}
            title={help}
            onClick={() => onSelect(id)}
            className="cx-spring"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              height: 32,
              padding: "0 12px",
              borderRadius: radii.pill,
              background: selected ? withAlpha(palette.panelBackground, 0.96) : "transparent",
              border: `1px solid ${selected ? withAlpha(palette.borderSoft, 0.85) : "transparent"}`,
              color: selected ? palette.ink : palette.inkSecondary,
              ...sizeStyle("body", "semibold")
            }}
          >
            <PhosphorGlyph id={glyph} size={iconSizes.control} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

export { readSkillEntry } from "./skill-model.js";
export type { SkillActions, SkillEntry, SkillImportResult } from "./skill-model.js";

/** The panel switcher with the one reload at the trailing edge (Swift `SkillsView` HStack). */
function SkillsControlsRow(props: {
  mode: ThemeMode;
  panel: SkillsPanel;
  withPlugins: boolean;
  onSelect: (panel: SkillsPanel) => void;
  onReload: () => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
      <SkillsPanelSwitcher
        mode={props.mode}
        panel={props.panel}
        withPlugins={props.withPlugins}
        onSelect={props.onSelect}
      />
      <span style={{ flex: 1 }} />
      <ToolbarButton
        mode={props.mode}
        label={uiText("skills.list.refresh")}
        glyph="arrow-clockwise"
        onClick={props.onReload}
      />
    </div>
  );
}

export interface SkillsViewProps {
  mode: ThemeMode;
  actions: SkillActions;
  /** skills.sh registry plane (`searchSkillRegistry` / `installFromRegistry`). */
  registryActions: RegistryActions;
  /** Native grant import (Rust consumes the picker grant; renderer never
   *  learns the path). Absent = no desktop bridge (honest import notice). */
  importPackage?: ((scope: "global" | "project") => Promise<SkillImportResult>) | undefined;
  /** Native save-dialog export (Swift `SkillDetailView.exportSkill`). */
  exportSkill?: ((skillId: string) => Promise<{ success: boolean; error?: string }>) | undefined;
  /** Claude Code plugins from a GitHub URL (Swift `ClaudePluginsPanel`); absent = no Plugins tab. */
  pluginCall?: PluginCall | undefined;
  /** Runtime `skillsVersion` scalar; a change re-lists the installed skills. */
  skillsVersion?: number | undefined;
  /** Where a new skill installs until the menu says otherwise: the app, or the project the page is for. */
  initialInstallScope?: "global" | "project" | undefined;
  /** A project's pane: one list of what runs in this project with its switches; no registry, no plugins. */
  projectScope?: boolean | undefined;
}

function deleteRequest(skill: SkillEntry, onConfirm: () => void): ConfirmRequest {
  return {
    actionId: "skill.delete",
    title: uiText("skills.detail.confirmTitle", { name: skill.name }),
    message: uiText("skills.detail.confirmMessage"),
    confirmLabel: uiText("skills.detail.deleteSkill"),
    onConfirm
  };
}

export function SkillsView({
  mode,
  actions,
  registryActions,
  importPackage,
  exportSkill,
  pluginCall,
  skillsVersion,
  initialInstallScope = "global",
  projectScope = false
}: SkillsViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const [filter, setFilter] = useState("");
  /** Swift `SkillsPanelSwitcher`: Installed | Browse | Plugins. */
  const [panel, setPanel] = useState<SkillsPanel>("installed");
  const [installScope, setInstallScope] = useState<"global" | "project">(initialInstallScope);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SkillEntry | null>(null);
  const confirm = useConfirmAlert(mode);
  const {
    skills,
    loading,
    error,
    pending,
    reload,
    exportSkillPackage,
    removeSkill,
    setProjectEnabled
  } = useInstalledSkills(actions, exportSkill, skillsVersion);

  const needle = filter.trim().toLowerCase();
  const visible =
    needle.length === 0
      ? skills
      : skills.filter(
          (skill) =>
            skill.name.toLowerCase().includes(needle) ||
            skill.description.toLowerCase().includes(needle)
        );

  const importSkill = async (): Promise<void> => {
    if (!importPackage || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const result = await importPackage(installScope);
      if (result.success) {
        setImportError(null);
        reload();
      } else {
        setImportError(result.error ?? uiText("skills.list.installFailed"));
      }
    } catch (error) {
      setImportError(unknownErrorMessage(error));
    } finally {
      setImporting(false);
    }
  };

  const onInstalled = (): void => {
    // Swift: switch back to Installed and reload after a registry install.
    setPanel("installed");
    reload();
  };

  if (selected) {
    return (
      <SkillDetailView
        mode={mode}
        skill={selected}
        actions={actions}
        exportSkill={exportSkill}
        onBack={() => {
          setSelected(null);
          reload();
        }}
      />
    );
  }

  return (
    // Swift pads the ScrollView itself (32 = `ShellModalMetrics.contentInset`,
    // 4 top / 28 bottom), so rows clip above the modal bottom, not at the edge.
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        height: "100%",
        padding: "4px 32px 28px",
        boxSizing: "border-box"
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          flex: 1,
          minHeight: 0,
          overflowY: panel === "browse" ? "hidden" : "auto"
        }}
      >
        {projectScope ? null : (
          <SkillsControlsRow
            mode={mode}
            panel={panel}
            withPlugins={pluginCall !== undefined}
            onSelect={setPanel}
            onReload={reload}
          />
        )}

        {projectScope ? (
          <span style={{ ...roleStyle("body", "semibold"), color: palette.inkSecondary }}>
            {uiText("skills.project.title")}
          </span>
        ) : null}

        {panel === "plugins" && pluginCall && !projectScope ? (
          <ClaudePluginsPanel mode={mode} call={pluginCall} />
        ) : panel === "browse" && !projectScope ? (
          <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
            <SkillRegistryBrowse
              mode={mode}
              actions={registryActions}
              installScope={installScope}
              onInstallScopeChange={setInstallScope}
              onInstalled={onInstalled}
            />
          </div>
        ) : (
          <>
            {importPackage ? (
              <SkillImportPanel
                mode={mode}
                installScope={installScope}
                onInstallScopeChange={setInstallScope}
                importing={importing}
                importError={importError}
                onChooseFile={() => void importSkill()}
              />
            ) : null}

            <SearchField
              mode={mode}
              size="large"
              fluid
              aria-label={uiText("skills.list.filter")}
              value={filter}
              placeholder={uiText("skills.list.searchPlaceholder")}
              onChange={(event) => setFilter(event.target.value)}
              onClear={() => setFilter("")}
              clearLabel={uiText("skills.list.clearSearch")}
              style={{ flexShrink: 0 }}
            />

            {error ? <InlineError mode={mode}>{error}</InlineError> : null}

            {loading && skills.length === 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[0, 1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    aria-hidden="true"
                    className="cx-skeleton cx-fade-in"
                    style={{
                      height: 52,
                      borderRadius: radii.panel,
                      background: withAlpha(palette.panelMuted, 0.6)
                    }}
                  />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState mode={mode}>
                {skills.length === 0
                  ? uiText("skills.list.empty")
                  : uiText("skills.list.noMatches")}
              </EmptyState>
            ) : (
              <ul
                aria-label={uiText("skills.list.label")}
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  flexShrink: 0
                }}
              >
                {visible.map((skill) => (
                  <SkillCard
                    key={skill.id}
                    mode={mode}
                    skill={skill}
                    pending={pending === skill.id}
                    onExport={(target) => exportSkillPackage(target)}
                    canExport={
                      !projectScope && Boolean(exportSkill) && (skill.source ?? "") !== "builtin"
                    }
                    projectSwitch={
                      projectScope
                        ? {
                            on: skill.projectEnabled !== false,
                            onToggle: () => setProjectEnabled(skill, skill.projectEnabled === false)
                          }
                        : undefined
                    }
                    onRemove={(target) =>
                      confirm.ask(deleteRequest(target, () => removeSkill(target)))
                    }
                    onOpen={actions.listFiles ? setSelected : undefined}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {confirm.element}
    </div>
  );
}
