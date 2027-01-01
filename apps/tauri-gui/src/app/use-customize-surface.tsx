/**
 * What a project decides for itself (memory, index, connectors, skills, hooks, shell & security, DocSync), for the
 * project homes and the Settings window's project group. Each pane is its settings, and — for memory, index,
 * connectors and skills — the pane's own list below them (Swift `CustomizePane.hasResourceView`).
 */

import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { RuntimePort } from "../application/project-port.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { UnavailableModelRef } from "../domain/unavailable-models.js";
import {
  CUSTOMIZE_PANES,
  customizePanes,
  type CustomizePaneEntry,
  type CustomizePaneId,
  type ProjectGroupSurface
} from "../application/shell-modal.js";
import type { ProjectPaneContent } from "../features/settings/SettingsProjectGroup.js";
import { KnowledgeIndexView } from "../features/settings/KnowledgeIndexView.js";
import {
  readKnowledgeIndexClearResult,
  readKnowledgeIndexStatus
} from "../domain/knowledge-index-presentation.js";
import type { SettingsSections } from "./use-settings-sections.js";
import { SettingsAppLink } from "../features/settings/SettingsMarkedRow.js";
import type { SettingsSlot } from "../features/settings/GenericSettingsSection.js";
import type { OwnSwitches } from "../features/settings/shell-security-port.js";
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
  /** The switches the project decides itself; null: the panes speak for the app or the general chats. */
  own?: OwnSwitches | null;
  /** The code project's Hooks page. */
  hooks?: ReactNode;
  /** The project's Shell & security page. */
  security?: ReactNode;
  /** Only a chat project's memory has an app setting behind it; a code project keeps its own. */
  memoryFollowsApp: boolean;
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
  /** What the index holds, for a page that shows it among other content. */
  indexList: ReactNode;
}

/** The pages that bring their own rows instead of the settings schema's. */
const ownPages = ({ hooks, security }: CustomizeSurfaceInput) => ({
  hooks: { settings: hooks },
  security: { settings: security }
});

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
      save: async (next: Record<string, unknown>, patch: Record<string, unknown>) => {
        await deps.actions.save(next, patch);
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
    facts: { sharedChatSpace: input.sharedChatSpace }
  };
  const inProject = !input.sharedChatSpace;
  /** A project's pane names itself and leads to the app's page of the same settings. */
  const projectPane = (
    id: CustomizePaneId,
    paneDeps: SchemaPaneDeps,
    onOpenApp: (() => void) | null,
    slots?: Record<string, SettingsSlot>
  ): ReactNode =>
    schemaPane(paneDeps, id, slots, {
      own: input.own,
      version: input.settingsVersion,
      heading: inProject
        ? {
            title: CUSTOMIZE_PANES[id].title,
            accessory: onOpenApp ? <SettingsAppLink mode={theme} onClick={onOpenApp} /> : undefined
          }
        : undefined
    });
  const openMemory = input.memoryFollowsApp ? () => onOpenSettings("memory") : null;

  const withResource = (id: CustomizePaneId, settings: ReactNode): ProjectPaneContent =>
    resources[id] ? { settings, resource: resources[id] } : { settings };

  const indexView = (embedded: boolean): ReactNode => (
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
      embedded={embedded}
    />
  );
  const content: Partial<Record<CustomizePaneId, ProjectPaneContent>> = {
    memory: withResource("memory", projectPane("memory", customizeDeps, openMemory)),
    index: {
      settings: projectPane("index", { ...customizeDeps, actions: indexActions }, null),
      resource: indexView(false)
    },
    mcp: withResource(
      "mcp",
      projectPane("mcp", customizeDeps, () => onOpenAppPage("connectors"))
    ),
    skills: withResource(
      "skills",
      projectPane("skills", customizeDeps, () => onOpenAppPage("skills"))
    ),
    ...ownPages(input),
    docsync: { settings: projectPane("docsync", customizeDeps, null, sections.docSyncSlots) }
  };

  return { panes: customizePanes(input.surface), content, indexList: indexView(true) };
}
