/**
 * Project panes of the Settings window — replica of the Swift project group:
 * what the open project decides for itself (memory, index, sub-agents,
 * MCP, skills, shell & security, DocSync). Each pane is its schema-driven
 * settings, and — for Memory / Index / MCP / Skills / DocSync — the pane's
 * own list below them (Swift `CustomizePane.hasResourceView`).
 */

import { Fragment, useCallback, useMemo, useState, type ReactNode } from "react";
import type { RuntimePort } from "../application/project-port.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { UnavailableModelRef } from "../domain/unavailable-models.js";
import {
  customizePanes,
  type CustomizePaneEntry,
  type CustomizePaneId,
  type ProjectGroupSurface
} from "../application/shell-modal.js";
import type { ProjectPaneContent } from "../features/settings/SettingsProjectGroup.js";
import { SubAgentModelRow } from "../features/settings/SettingsCatalogModelPicker.js";
import { KnowledgeIndexView } from "../features/settings/KnowledgeIndexView.js";
import {
  readKnowledgeIndexClearResult,
  readKnowledgeIndexStatus
} from "../domain/knowledge-index-presentation.js";
import type { SettingsSections } from "./use-settings-sections.js";
import { SettingsAccentLink, SettingsNote } from "../features/settings/settings-controls.js";
import { uiText } from "../i18n/ui-text.js";
import type { SettingsDeepLinkTarget } from "../features/settings/settings-schema.js";
import { schemaPane, type SchemaPaneDeps, type SettingsProviders } from "./use-settings-surface.js";

export interface CustomizeSurfaceInput {
  theme: ThemeMode;
  surface: ProjectGroupSurface;
  chatStore: RuntimePort;
  deps: SchemaPaneDeps;
  sections: SettingsSections;
  providers: SettingsProviders;
  /** Checked models a live provider listing proves gone; the sub-agent picker omits them. */
  unavailableModels: ReadonlyArray<UnavailableModelRef>;
  /** Opens Settings at an app category ("Manage models…", Index › "Open Settings"). */
  onOpenSettings: (category: string) => void;
  /** Opens the app's Skills or Connectors page (a project note's "also applies here" link). */
  onOpenAppPage: (page: "skills" | "connectors") => void;
  /** The per-pane resource lists (MemoryView, McpView, SkillsView). */
  resources: Partial<Record<CustomizePaneId, ReactNode>>;
  /** Chat surface and the active project is the shared Mokun Chat space. */
  sharedChatSpace: boolean;
  /** The project's own values of the skill and connector switches; absent: they follow the app. */
  overrides?: { skillsOverridden: boolean; mcpOverridden: boolean } | null;
  /** Drops a project's own value of one pane's switches ("Use the app setting"). */
  onClearOverride?: (pane: "skills" | "mcp") => Promise<void>;
  /** Changes when the settings were rewritten from here: the panes read them again. */
  settingsVersion?: number | undefined;
  /** Capability-plane platform: Shell copy and the Docker toggle follow what the OS sandbox does. */
  platform: DesktopPlatform;
  /** Runtime `folderIndexProgress` scalar for the Index pane's activity line. */
  folderIndexProgress: unknown;
  /** Native home directory (empty when unknown). */
  homeDir: string;
  /** Opens or reveals an indexed path in the file manager. */
  onOpenPath?: ((path: string, reveal: boolean) => void) | undefined;
  /** Capability-plane `revealInFileManagerLabel`. */
  revealLabel?: string | undefined;
}

export interface CustomizeSurface {
  panes: CustomizePaneEntry[];
  content: Partial<Record<CustomizePaneId, ProjectPaneContent>>;
}

export function useCustomizeSurface(input: CustomizeSurfaceInput): CustomizeSurface {
  const { theme, chatStore, deps, sections, resources, onOpenSettings, onOpenAppPage } = input;
  const loadKnowledgeStatus = useCallback(async () => {
    const outcome = await chatStore.executeRaw("getProjectKnowledgeStatus", undefined);
    return outcome.kind === "ok" ? readKnowledgeIndexStatus(outcome.result) : null;
  }, [chatStore]);
  const setFolderIndexPaused = useCallback(
    (paused: boolean) => chatStore.execute("setFolderIndexPaused", { paused }),
    [chatStore]
  );
  const clearKnowledgeIndex = useCallback(
    async (rebuild: boolean) => {
      const outcome = await chatStore.executeRaw("clearProjectKnowledgeIndex", { rebuild });
      return outcome.kind === "ok" && readKnowledgeIndexClearResult(outcome.result) !== null;
    },
    [chatStore]
  );

  // The Index list reloads after the "Search documents" switch saves (Swift
  // `onChange(of: cachedSettings?.projectKnowledgeEnabled)`).
  const [searchEnabled, setSearchEnabled] = useState<boolean | undefined>(undefined);
  const indexActions = useMemo(
    () => ({
      load: deps.actions.load,
      save: async (next: Record<string, unknown>) => {
        await deps.actions.save(next);
        setSearchEnabled(next.projectKnowledgeEnabled === true);
      }
    }),
    [deps.actions]
  );
  const customizeDeps = {
    ...deps,
    onNavigate: (target: SettingsDeepLinkTarget) =>
      target === "skills" || target === "connectors"
        ? onOpenAppPage(target)
        : onOpenSettings(target),
    facts: {
      sharedChatSpace: input.sharedChatSpace,
      platform: input.platform,
      skillsOverridden: input.overrides?.skillsOverridden === true,
      mcpOverridden: input.overrides?.mcpOverridden === true
    }
  };
  const overrideNote = (pane: "skills" | "mcp"): ReactNode =>
    input.onClearOverride ? (
      <SettingsNote
        mode={theme}
        trailing={
          <SettingsAccentLink
            mode={theme}
            label={uiText("settings.project.useAppSetting")}
            onClick={() => void input.onClearOverride?.(pane).catch(() => {})}
          />
        }
      >
        {uiText("settings.project.ownNote")}
      </SettingsNote>
    ) : null;

  const withResource = (id: CustomizePaneId, settings: ReactNode): ProjectPaneContent =>
    resources[id] ? { settings, resource: resources[id] } : { settings };

  const content: Partial<Record<CustomizePaneId, ProjectPaneContent>> = {
    memory: withResource("memory", schemaPane(customizeDeps, "memory")),
    index: {
      settings: schemaPane({ ...customizeDeps, actions: indexActions }, "index"),
      resource: (
        <KnowledgeIndexView
          mode={theme}
          load={loadKnowledgeStatus}
          progress={input.folderIndexProgress}
          searchEnabled={searchEnabled}
          homeDir={input.homeDir}
          onSetPaused={setFolderIndexPaused}
          onClear={clearKnowledgeIndex}
          onOpenPath={input.onOpenPath}
          revealLabel={input.revealLabel}
          sharedChatSpace={input.sharedChatSpace}
        />
      )
    },
    subAgents: {
      settings: schemaPane(customizeDeps, "subAgents", {
        subAgentRole: (context) => (
          <SubAgentModelRow
            mode={theme}
            {...context}
            loadProviders={input.providers.list}
            unavailableModels={input.unavailableModels}
            onManageModels={() => onOpenSettings("providers")}
          />
        )
      })
    },
    mcp: withResource(
      "mcp",
      <Fragment key={input.settingsVersion ?? 0}>
        {schemaPane(customizeDeps, "mcp", { overrideNote: overrideNote("mcp") })}
      </Fragment>
    ),
    skills: withResource(
      "skills",
      <Fragment key={input.settingsVersion ?? 0}>
        {schemaPane(customizeDeps, "skills", { overrideNote: overrideNote("skills") })}
      </Fragment>
    ),
    security: {
      settings: schemaPane(customizeDeps, "security", {
        sandboxStatus: sections.sandboxStatusSection,
        projectHooks: sections.projectHooksSection,
        skillHookApprovals: sections.skillHookApprovalsSection
      })
    },
    docsync: { settings: schemaPane(customizeDeps, "docsync"), resource: sections.docSyncSection }
  };

  return { panes: customizePanes(input.surface), content };
}
