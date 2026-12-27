/**
 * The Memory, Index, MCP and Skills panes of one named chat project: the same pane bodies the
 * Settings window shows for the focused project (`use-customize-surface.tsx`), reading and writing
 * through a port that names the project by id (`project-port.ts`) — so a project home or the shared
 * space's options show their own project whichever chat the runtime has focused.
 */

import { writeSettingsPatch } from "../application/settings-write.js";
import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { commandOutcomeOf, requireDone } from "../application/command-outcome.js";
import { appScopedPort, projectScopedPort, type RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import { readKnowledgeIndexStatus } from "../domain/knowledge-index-presentation.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { SettingsSections } from "./use-settings-sections.js";
import type { SchemaPaneDeps } from "./use-settings-surface.js";
import {
  useCustomizeSurface,
  type CustomizeSurface,
  type CustomizeSurfaceInput
} from "./use-customize-surface.js";
import { useIpcActions, type UtilityActions } from "./use-ipc-actions.js";
import { customizeResourceNodes, type ResourceNodesInput } from "./utility-panes.js";

/** What the app level hands every project's panes (the same inputs the Settings window's panes get). */
export interface ProjectPaneEnv {
  theme: ThemeMode;
  customize: Omit<
    CustomizeSurfaceInput,
    "chatStore" | "deps" | "sections" | "resources" | "sharedChatSpace" | "surface"
  >;
  schemaDeps: SchemaPaneDeps;
  sections: SettingsSections;
  resources: Omit<
    ResourceNodesInput,
    "actions" | "workspaceRoot" | "sharedChatSpace" | "projectId" | "memoryEnabled"
  >;
}

/** Whether a project stores its own value of the switches, or follows the app (`switches.<key>.origin`). */
export interface SwitchOverrides {
  skillsOverridden: boolean;
  mcpOverridden: boolean;
}

/** The overrides of one `listSkills` answer; null when the runtime sends no switches. */
export function readSwitchOverrides(result: unknown): SwitchOverrides | null {
  const switches = isRecord(result) && isRecord(result.switches) ? result.switches : null;
  if (!switches) return null;
  const projectOwns = (key: string): boolean =>
    isRecord(switches[key]) && switches[key].origin === "project";
  return {
    skillsOverridden: projectOwns("skillsEnabled"),
    mcpOverridden: projectOwns("mcpEnabled")
  };
}

/** Whether the master switches of the lists below them are on (`switches.<key>.value`); on until read. */
export interface SwitchGates {
  skillsOn: boolean;
  mcpOn: boolean;
}

export const SWITCHES_ON: SwitchGates = { skillsOn: true, mcpOn: true };

export function readSwitchGates(result: unknown): SwitchGates {
  const switches = isRecord(result) && isRecord(result.switches) ? result.switches : null;
  const on = (key: string): boolean => {
    const entry = switches?.[key];
    return !(isRecord(entry) && entry.value === false);
  };
  return { skillsOn: on("skillsEnabled"), mcpOn: on("mcpEnabled") };
}

/** The switches each pane's "Use the app setting" drops. */
const OVERRIDE_KEYS = { skills: ["skillsEnabled"], mcp: ["mcpEnabled"] } as const;

export interface ProjectPanes {
  port: RuntimePort;
  /** A project's own values of the switches; null for the app and the shared space. */
  overrides: SwitchOverrides | null;
  /** The master switches the Skills and Connectors lists dim under. */
  gates: SwitchGates;
  clearOverride: (pane: keyof typeof OVERRIDE_KEYS) => Promise<void>;
  /** Changes when the settings behind the panes were rewritten here: panes remount to read them. */
  settingsVersion: number;
  actions: UtilityActions;
  settings: {
    load: () => Promise<Record<string, unknown> | null>;
    save: SettingsRecordPort["save"];
  };
  loadKnowledgeStatus: () => Promise<ReturnType<typeof readKnowledgeIndexStatus>>;
  /** The scope's last loaded or saved `chatSpaceMemoryEnabled`; null until known. */
  memoryOn: boolean | null;
  content: CustomizeSurface["content"];
}

/** What the home's overview and sections read through `port`: memories, settings and the index status. */
export function usePortPanes(
  port: RuntimePort,
  options: { overrides?: boolean; gates?: boolean; skillsVersion?: number | undefined } = {}
): Pick<
  ProjectPanes,
  | "actions"
  | "settings"
  | "loadKnowledgeStatus"
  | "memoryOn"
  | "overrides"
  | "gates"
  | "clearOverride"
  | "settingsVersion"
> {
  const actions = useIpcActions(port);
  const [memoryOn, setMemoryOn] = useState<boolean | null>(null);
  const [overrides, setOverrides] = useState<SwitchOverrides | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [gates, setGates] = useState<SwitchGates>(SWITCHES_ON);
  const withOverrides = options.overrides === true;
  const withSwitches = withOverrides || options.gates === true;
  const loadOverrides = useCallback(async () => {
    const listed = await port.executeRaw("listSkills", undefined);
    if (listed.kind !== "ok") return;
    setOverrides(readSwitchOverrides(listed.result));
    setGates(readSwitchGates(listed.result));
  }, [port]);
  // A change from anywhere (this window, another runtime process) bumps `skillsVersion`.
  useEffect(() => {
    if (withSwitches) void loadOverrides().catch(() => {});
  }, [withSwitches, loadOverrides, options.skillsVersion]);
  const settings = useMemo<ProjectPanes["settings"]>(
    () => ({
      load: async () => {
        const outcome = await port.executeRaw("getSettings", undefined);
        const record = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
        if (record) setMemoryOn(record.chatSpaceMemoryEnabled === true);
        if (withSwitches) await loadOverrides();
        return record;
      },
      save: async (next, patch) => {
        await writeSettingsPatch(port, patch, () => next);
        if ("chatSpaceMemoryEnabled" in next) setMemoryOn(next.chatSpaceMemoryEnabled === true);
        if (withSwitches) await loadOverrides();
      }
    }),
    [port, withSwitches, loadOverrides]
  );
  const clearOverride = useCallback(
    async (pane: keyof typeof OVERRIDE_KEYS) => {
      const current = async (): Promise<Record<string, unknown>> => {
        const record = requireDone(
          commandOutcomeOf(await port.executeRaw("getSettings", undefined))
        );
        return record as Record<string, unknown>;
      };
      await writeSettingsPatch(port, {}, current, { clearOverrides: [...OVERRIDE_KEYS[pane]] });
      await loadOverrides();
      setSettingsVersion((version) => version + 1);
    },
    [port, loadOverrides]
  );
  const loadKnowledgeStatus = useMemo(
    () => async () => {
      const outcome = await port.executeRaw("getProjectKnowledgeStatus", undefined);
      return outcome.kind === "ok" ? readKnowledgeIndexStatus(outcome.result) : null;
    },
    [port]
  );
  return {
    actions,
    settings,
    loadKnowledgeStatus,
    memoryOn,
    overrides: withOverrides ? overrides : null,
    gates,
    clearOverride,
    settingsVersion: settingsVersion + (options.skillsVersion ?? 0)
  };
}

/**
 * What a pane speaks for: one chat project (`project`: its own overrides of the switches), the shared
 * chat space (`space`: memory and search) or the app (`app`: skills and connectors, the same on every tab).
 */
export type PaneScope = "project" | "space" | "app";

export function useProjectPanes(
  env: ProjectPaneEnv,
  chatStore: ChatStore,
  project: { id: string; workspaceRoot?: string | undefined },
  scope: PaneScope
): ProjectPanes {
  const shared = scope !== "project";
  const port = useMemo(
    () =>
      scope === "app"
        ? appScopedPort(chatStore)
        : projectScopedPort(chatStore, project.id, scope === "project" ? "project" : undefined),
    [chatStore, project.id, scope]
  );
  const base = usePortPanes(port, {
    overrides: scope === "project",
    gates: scope !== "space",
    skillsVersion: env.resources.skillsVersion
  });
  const { actions, settings, loadKnowledgeStatus, memoryOn } = base;
  const deps = useMemo<SchemaPaneDeps>(
    () => ({ ...env.schemaDeps, actions: settings }),
    [env.schemaDeps, settings]
  );
  const resources = customizeResourceNodes({
    ...env.resources,
    actions,
    workspaceRoot: project.id,
    sharedChatSpace: shared,
    projectId: project.id,
    memoryEnabled: true,
    gates: base.gates,
    projectScope: scope === "project"
  });
  const surface = useCustomizeSurface({
    ...env.customize,
    surface: "design",
    chatStore: port,
    deps,
    sections: env.sections,
    resources,
    sharedChatSpace: shared,
    overrides: base.overrides,
    onClearOverride: base.clearOverride,
    settingsVersion: base.settingsVersion
  });
  return {
    port,
    actions,
    settings,
    loadKnowledgeStatus,
    memoryOn,
    overrides: base.overrides,
    gates: base.gates,
    clearOverride: base.clearOverride,
    settingsVersion: base.settingsVersion,
    content: surface.content
  };
}
