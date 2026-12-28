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
import { ownSections, type ProjectHomeSection } from "../application/project-home.js";
import { isRecord } from "../domain/is-record.js";
import { hasOwnListing, readOwnSwitchKeys } from "../domain/switch-origins.js";
import type { OwnSwitches } from "../features/settings/shell-security-port.js";
import { readKnowledgeIndexStatus } from "../domain/knowledge-index-presentation.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { shellSecurityPane, type ShellSecurityEnv } from "./ShellSecurityPane.js";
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
    | "chatStore"
    | "deps"
    | "sections"
    | "resources"
    | "sharedChatSpace"
    | "surface"
    | "security"
    | "memoryFollowsApp"
  >;
  schemaDeps: SchemaPaneDeps;
  shellSecurity: ShellSecurityEnv;
  sections: SettingsSections;
  resources: Omit<
    ResourceNodesInput,
    "actions" | "workspaceRoot" | "sharedChatSpace" | "projectId" | "memoryEnabled"
  >;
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

/** No list holds an entry only this project switched off. */
const NO_OWN_LISTINGS = { skills: false, mcp: false };

export interface ProjectPanes {
  port: RuntimePort;
  /** The switches the project decides itself; null for the app and the shared space. */
  own: OwnSwitches | null;
  /** The sections of its home in which the project decides something itself. */
  ownSections: ReadonlySet<ProjectHomeSection>;
  /** The master switches the Skills and Connectors lists dim under. */
  gates: SwitchGates;
  /** Changes when the settings behind the panes were rewritten here or elsewhere: they read them again. */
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
  indexList: CustomizeSurface["indexList"];
}

interface SwitchOrigins {
  own: OwnSwitches | null;
  sections: ReadonlySet<ProjectHomeSection>;
  gates: SwitchGates;
  /** Changes when the switches were rewritten here or elsewhere. */
  version: number;
  reload: () => Promise<void>;
}

/** Where the switches of `port`'s scope come from, and the way back to the app's value. */
function useSwitchOrigins(
  port: RuntimePort,
  withOverrides: boolean,
  withSwitches: boolean,
  skillsVersion: number | undefined
): SwitchOrigins {
  const [ownKeys, setOwnKeys] = useState<ReadonlySet<string> | null>(null);
  const [ownListings, setOwnListings] = useState(NO_OWN_LISTINGS);
  const [gates, setGates] = useState<SwitchGates>(SWITCHES_ON);
  const [writes, setWrites] = useState(0);
  const reload = useCallback(async () => {
    const listed = await port.executeRaw("listSkills", undefined);
    if (listed.kind !== "ok") return;
    setOwnKeys(readOwnSwitchKeys(listed.result));
    setGates(readSwitchGates(listed.result));
    if (!withOverrides) return;
    const servers = await port.executeRaw("listMcpServers", undefined);
    setOwnListings({
      skills: isRecord(listed.result) && hasOwnListing(listed.result.skills),
      mcp:
        servers.kind === "ok" && isRecord(servers.result) && hasOwnListing(servers.result.servers)
    });
  }, [port, withOverrides]);
  // A change from anywhere (this window, another runtime process) bumps `skillsVersion`.
  useEffect(() => {
    if (withSwitches) void reload().catch(() => {});
  }, [withSwitches, reload, skillsVersion]);
  const followApp = useCallback(
    async (key: string) => {
      const current = async (): Promise<Record<string, unknown>> => {
        const record = requireDone(
          commandOutcomeOf(await port.executeRaw("getSettings", undefined))
        );
        return record as Record<string, unknown>;
      };
      await writeSettingsPatch(port, {}, current, { clearOverrides: [key] });
      await reload();
      setWrites((count) => count + 1);
    },
    [port, reload]
  );
  const own = useMemo<OwnSwitches | null>(
    () => (withOverrides && ownKeys ? { keys: ownKeys, followApp } : null),
    [withOverrides, ownKeys, followApp]
  );
  const sections = useMemo(() => ownSections(own?.keys, ownListings), [own, ownListings]);
  return { own, sections, gates, version: writes + (skillsVersion ?? 0), reload };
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
  | "own"
  | "ownSections"
  | "gates"
  | "settingsVersion"
> {
  const actions = useIpcActions(port);
  const [memoryOn, setMemoryOn] = useState<boolean | null>(null);
  const withSwitches = options.overrides === true || options.gates === true;
  const { own, sections, gates, version, reload } = useSwitchOrigins(
    port,
    options.overrides === true,
    withSwitches,
    options.skillsVersion
  );
  const settings = useMemo<ProjectPanes["settings"]>(
    () => ({
      load: async () => {
        const outcome = await port.executeRaw("getSettings", undefined);
        const record = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
        if (record) setMemoryOn(record.chatSpaceMemoryEnabled === true);
        if (withSwitches) await reload();
        return record;
      },
      save: async (next, patch) => {
        await writeSettingsPatch(port, patch, () => next);
        if ("chatSpaceMemoryEnabled" in next) setMemoryOn(next.chatSpaceMemoryEnabled === true);
        if (withSwitches) await reload();
      }
    }),
    [port, withSwitches, reload]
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
    own,
    ownSections: sections,
    gates,
    settingsVersion: version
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
    own: base.own,
    settingsVersion: base.settingsVersion,
    memoryFollowsApp: true,
    security:
      scope === "project"
        ? shellSecurityPane({
            env: env.shellSecurity,
            mode: env.theme,
            level: "chat",
            projectId: project.id,
            platform: env.customize.platform,
            homeDir: env.customize.homeDir,
            version: base.settingsVersion,
            onOpenAppSettings: () => env.customize.onOpenSettings("shell")
          })
        : undefined
  });
  return {
    port,
    actions,
    settings,
    loadKnowledgeStatus,
    memoryOn,
    own: base.own,
    ownSections: base.ownSections,
    gates: base.gates,
    settingsVersion: base.settingsVersion,
    content: surface.content,
    indexList: surface.indexList
  };
}
