/**
 * Content of the shell dialogs that are resource views rather than settings:
 * Providers (Settings › Providers) and the
 * Memory / MCP / Skills lists under their project panes. Moved out of
 * `App.tsx` when those views stopped being in-window destinations.
 */

import type { JSX, ReactNode } from "react";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";
import type { UtilityActions } from "./use-ipc-actions.js";
import type { ProjectTrustQueue } from "./use-project-trust.js";
import type { CredentialBridge } from "../infrastructure/tauri/credential-bridge.js";
import type { LocalEngineStatus } from "../domain/local-engine.js";
import type { ConnectedProviderRow } from "../domain/connected-providers.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { ProviderCatalogStatusRow } from "../domain/provider-catalog-status.js";
import type { ModelChoiceRef } from "../domain/unavailable-models.js";
import type { CustomizePaneId } from "../application/shell-modal.js";
import { RevalidateCatalogsOnOpen } from "../features/providers/RevalidateCatalogsOnOpen.js";
import { ProvidersView } from "../features/providers/ProvidersView.js";
import { McpView } from "../features/mcp/McpView.js";
import { MemoryView } from "../features/memory/MemoryView.js";
import { SkillsView } from "../features/skills/SkillsView.js";
import { mcpBundleActions } from "./mcp-bundle-actions.js";
import { skillImportActions } from "./skill-import-actions.js";
import type { SecretChange } from "../domain/settings-secret-patch.js";

export interface UtilityPanesInput {
  theme: ThemeMode;
  commands: AppCommands;
  actions: UtilityActions;
  credentialBridge: CredentialBridge | null;
  syncSettingsToRuntime: (change?: SecretChange) => Promise<void>;
  connectionId: string | null;
  memoryEnabled: boolean;
  /** The memory list is per workspace: a new root reloads it. */
  workspaceRoot: string;
  providerCatalogStatus: ReadonlyArray<ProviderCatalogStatusRow>;
  /** Runtime `connectedProviders` / `modelChoices`; null on an older runtime. */
  connectedProviders: ReadonlyArray<ConnectedProviderRow> | null;
  modelChoices: ReadonlyArray<ModelChoiceRef> | null;
  /** Runtime `localEngine`; null without the engine. */
  localEngine: LocalEngineStatus | null;
  platform: DesktopPlatform;
  projectTrust: ProjectTrustQueue;
  /** Chat surface and the open project is the shared Mokun Chat space. */
  sharedChatSpace: boolean;
  /** The focused chat is generating. */
  chatRunning: boolean;
  /** Runtime `skillsVersion` scalar (absent until the first snapshot). */
  skillsVersion: number | undefined;
  /** Runtime `mcpConnected` / `mcpTotal` scalars. */
  mcpServerCounts: { connected: number; total: number } | undefined;
}

export function providersPaneNode(input: UtilityPanesInput): ReactNode {
  const { commands, syncSettingsToRuntime } = input;
  return (
    <>
      <RevalidateCatalogsOnOpen actions={input.actions.providersActions} />
      <ProvidersView
        mode={input.theme}
        actions={input.actions.providersActions}
        settingsActions={{
          load: commands.loadSettings,
          save: commands.saveSettings
        }}
        credentialBridge={input.credentialBridge}
        activeModel={commands.settings.activeModel}
        availableModels={commands.settings.availableModels}
        catalogStatus={input.providerCatalogStatus}
        platform={input.platform}
        connectedProviders={input.connectedProviders}
        modelChoices={input.modelChoices}
        localEngine={input.localEngine}
        onChanged={(change) => void syncSettingsToRuntime(change)}
      />
    </>
  );
}

/** The lists under the project panes Memory / MCP / Skills. */
export type ResourceNodesInput = Pick<
  UtilityPanesInput,
  | "theme"
  | "actions"
  | "connectionId"
  | "memoryEnabled"
  | "workspaceRoot"
  | "projectTrust"
  | "sharedChatSpace"
  | "chatRunning"
  | "skillsVersion"
  | "mcpServerCounts"
> & {
  /** The chat project the lists speak for; absent: the focused chat's (skill import / export go native). */
  projectId?: string | undefined;
  /** The master switches the Skills and Connectors lists sit under: off dims the list and takes no input. */
  gates?: { skillsOn: boolean; mcpOn: boolean } | undefined;
  /** A project's panes: one list per pane of what runs in the project, switches for the project only. */
  projectScope?: boolean | undefined;
};

/** A list under its master switch reads inactive and takes no input while the switch is off. */
function Gated({ on, children }: { on: boolean; children: ReactNode }): JSX.Element {
  return (
    <div
      {...(on ? {} : { inert: true, "aria-disabled": true })}
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        opacity: on ? 1 : 0.5
      }}
    >
      {children}
    </div>
  );
}

export function customizeResourceNodes(
  input: ResourceNodesInput
): Partial<Record<CustomizePaneId, ReactNode>> {
  const { actions } = input;
  const skillImport = skillImportActions(input.connectionId, input.projectId);
  return {
    memory: (
      <MemoryView
        key={input.workspaceRoot}
        mode={input.theme}
        actions={actions.memoryActions}
        memoryEnabled={input.memoryEnabled}
      />
    ),
    mcp: (
      <Gated on={input.gates?.mcpOn ?? true}>
        <McpView
          // A connector change made by another runtime process bumps `skillsVersion`: list again.
          key={input.skillsVersion}
          mode={input.theme}
          actions={actions.mcpActions}
          pendingTrustCount={input.projectTrust.waiting.servers.length}
          onReviewPendingTrust={input.projectTrust.present}
          sharedChatSpace={input.sharedChatSpace}
          projectScope={input.projectScope === true}
          chatRunning={input.chatRunning}
          serverCounts={input.mcpServerCounts}
          bundleActions={mcpBundleActions(input.connectionId, input.projectId)}
        />
      </Gated>
    ),
    skills: (
      <Gated on={input.gates?.skillsOn ?? true}>
        <SkillsView
          mode={input.theme}
          actions={actions.skillsActions}
          registryActions={actions.skillsActions.registry}
          pluginCall={actions.skillsActions.pluginCall}
          importPackage={skillImport.installPackage}
          exportSkill={skillImport.exportSkill}
          skillsVersion={input.skillsVersion}
          initialInstallScope={input.sharedChatSpace ? "global" : "project"}
          projectScope={input.projectScope === true}
        />
      </Gated>
    )
  };
}
