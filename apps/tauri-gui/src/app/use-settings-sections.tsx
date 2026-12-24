/**
 * IPC-backed settings sections shared by the app and project pages of Settings:
 * backup (with the settings file) + project index, DocSync, language servers, allowlist, permission rules, project
 * hooks and skill-hook approvals. Pane assembly lives in
 * `use-settings-surface.tsx` (app-wide) and `use-customize-surface.tsx`
 * (per project).
 */

import { useMemo, type ComponentProps, type JSX } from "react";
import type { AppCommands } from "./use-app-commands.js";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { platformCopy, type DesktopPlatform } from "../domain/capabilities.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { BackupSettings } from "../features/settings/BackupSettings.js";
import { DocSyncView } from "../features/docsync/DocSyncView.js";
import { SecretStoreRow } from "../features/settings/SecretStoreRow.js";
import { secretStoreActionsFor } from "./secret-store-ipc-actions.js";
import { OsSandboxStatusRow } from "../features/settings/OsSandboxStatusRow.js";
import { OfficePackSettings } from "../features/settings/OfficePackSettings.js";
import { ProjectHooksSettings } from "../features/settings/ProjectHooksSettings.js";
import { SkillHookApprovalsSettings } from "../features/settings/SkillHookApprovalsSettings.js";
import { LanguageServersSettings } from "../features/settings/LanguageServersSettings.js";
import { AllowedCommandsSettings } from "../features/settings/AllowedCommandsSettings.js";
import { PermissionRulesSettings } from "../features/settings/PermissionRulesSettings.js";
import { ProjectIndexSettings } from "../features/settings/ProjectIndexSettings.js";
import { SettingsFileSettings } from "../features/settings/SettingsFileSettings.js";
import { ShareSetupSettings } from "../features/settings/ShareSetupSettings.js";
import { shareSetupActions } from "./share-setup-actions.js";
import {
  desktopBridgeAvailable,
  exportMokunBackupToSaveDialog,
  importMokunBackupFromGrant,
  pickFile
} from "../infrastructure/tauri/desktop-bridge.js";
import { restoredGrantsPort } from "./restored-grants-port.js";
import { uiText } from "../i18n/ui-text.js";

export interface SettingsSectionsInput {
  theme: ThemeMode;
  commands: AppCommands;
  chatStore: ChatStore;
  platform: DesktopPlatform;
  /** The user's home, for abbreviating paths. */
  homeDir: string;
}

export interface SettingsSections {
  backupSection: JSX.Element;
  projectIndexSection: JSX.Element;
  docSyncSection: JSX.Element;
  sandboxStatusSection: JSX.Element;
  secretStoreSection: JSX.Element;
  languageServersSection: JSX.Element;
  officePackSection: JSX.Element;
  allowedCommandsSection: JSX.Element;
  permissionRulesSection: JSX.Element;
  projectHooksSection: JSX.Element;
  skillHookApprovalsSection: JSX.Element;
}

function backupStampFilename(): string {
  const stamp = new Date().toISOString().slice(0, 10);
  return `mokun-backup-${stamp}.zip`;
}

async function rebuildProjectIndex(
  chatStore: ChatStore
): Promise<{ success: boolean; count?: number; error?: string }> {
  const outcome = await chatStore.executeRaw("rebuildChatProjectIndex", undefined);
  if (outcome.kind !== "ok") return { success: false, error: outcome.message };
  const result = isRecord(outcome.result) ? outcome.result : {};
  return {
    success: result.success === true,
    ...(typeof result.count === "number" ? { count: result.count } : {}),
    ...(typeof result.error === "string" ? { error: result.error } : {})
  };
}

function backupActions(
  connectionId: string | null | undefined
): NonNullable<ComponentProps<typeof BackupSettings>["actions"]> {
  return {
    exportBackup: async (options) => {
      if (!connectionId) {
        return { success: false, error: uiText("app.errors.notConnectedRuntime") };
      }
      return exportMokunBackupToSaveDialog(connectionId, {
        defaultFilename: backupStampFilename(),
        ...options
      });
    },
    importBackup: async (mode, password) => {
      if (!connectionId) {
        return { success: false, error: uiText("app.errors.notConnectedRuntime") };
      }
      const picked = await pickFile({
        title: uiText("app.pickers.importData"),
        extensions: ["zip"]
      });
      if (!picked) return { success: false, cancelled: true };
      return importMokunBackupFromGrant(connectionId, picked.grantId, mode, password);
    }
  };
}

/** Backup › local backup, then Share setup and the settings file under it. */
function useBackupSection({
  theme,
  commands,
  chatStore,
  platform,
  homeDir
}: SettingsSectionsInput): JSX.Element {
  const connectionId = commands.view.stream.connectionId;
  const grantsPort = useMemo(
    () => (connectionId ? restoredGrantsPort(chatStore, commands.refreshProjects) : null),
    [chatStore, connectionId, commands.refreshProjects]
  );
  return useMemo(
    () => (
      <>
        <BackupSettings
          mode={theme}
          device={platformCopy(platform).thisDevice}
          restored={{ port: grantsPort, homeDir }}
          after={
            <>
              <ShareSetupSettings
                mode={theme}
                actions={shareSetupActions(chatStore, commands.view.stream.connectionId)}
              />
              <SettingsFileSettings
                mode={theme}
                actions={{
                  load: commands.loadSettings,
                  importSettings: commands.importSettings
                }}
              />
            </>
          }
          actions={
            desktopBridgeAvailable() ? backupActions(commands.view.stream.connectionId) : null
          }
        />
      </>
    ),
    [
      theme,
      chatStore,
      commands.view.stream.connectionId,
      commands.loadSettings,
      commands.importSettings,
      platform,
      grantsPort,
      homeDir
    ]
  );
}

export function useSettingsSections({
  theme,
  commands,
  chatStore,
  platform,
  homeDir
}: SettingsSectionsInput): SettingsSections {
  const backupSection = useBackupSection({ theme, commands, chatStore, platform, homeDir });

  const projectIndexSection = useMemo(
    () => <ProjectIndexSettings mode={theme} rebuild={() => rebuildProjectIndex(chatStore)} />,
    [theme, chatStore]
  );

  const docSyncSection = useMemo(
    () => (
      <DocSyncView
        mode={theme}
        actions={{ loadStatus: commands.loadDocSyncStatus, syncNow: commands.syncDocSync }}
      />
    ),
    [theme, commands.loadDocSyncStatus, commands.syncDocSync]
  );

  const officePackSection = useMemo(
    () => (
      <OfficePackSettings
        mode={theme}
        actions={{
          load: commands.loadOfficePack,
          install: commands.installOfficePack,
          remove: commands.removeOfficePack
        }}
      />
    ),
    [theme, commands.loadOfficePack, commands.installOfficePack, commands.removeOfficePack]
  );

  const sandboxStatusSection = useMemo(
    () => (
      <OsSandboxStatusRow
        mode={theme}
        actions={{ load: commands.loadOsSandboxStatus, setUp: commands.setupOsSandbox }}
      />
    ),
    [theme, commands.loadOsSandboxStatus, commands.setupOsSandbox]
  );

  const secretStoreSection = useMemo(
    () => <SecretStoreRow mode={theme} actions={secretStoreActionsFor(chatStore)} />,
    [theme, chatStore]
  );

  const languageServersSection = useMemo(
    () => (
      <LanguageServersSettings
        mode={theme}
        actions={{ list: commands.listLspServers, install: commands.installLspServer }}
      />
    ),
    [theme, commands.listLspServers, commands.installLspServer]
  );

  const allowedCommandsSection = useMemo(
    () => (
      <AllowedCommandsSettings
        mode={theme}
        actions={{
          load: commands.loadAllowedCommands,
          add: commands.addAllowedCommands,
          remove: commands.removeAllowedCommands
        }}
      />
    ),
    [
      theme,
      commands.loadAllowedCommands,
      commands.addAllowedCommands,
      commands.removeAllowedCommands
    ]
  );

  const permissionRulesSection = useMemo(
    () => (
      <PermissionRulesSettings
        mode={theme}
        actions={{ load: commands.loadPermissionRules, edit: commands.editPermissionRule }}
      />
    ),
    [theme, commands.loadPermissionRules, commands.editPermissionRule]
  );

  const projectHooksSection = useMemo(
    () => (
      <ProjectHooksSettings
        mode={theme}
        actions={{
          load: commands.loadProjectHooks,
          save: commands.saveProjectHooks,
          trustImported: commands.trustImportedHooks
        }}
      />
    ),
    [theme, commands.loadProjectHooks, commands.saveProjectHooks, commands.trustImportedHooks]
  );

  const skillHookApprovalsSection = useMemo(
    () => (
      <SkillHookApprovalsSettings
        mode={theme}
        actions={{
          load: commands.loadSkillHookApprovals,
          revoke: commands.revokeSkillHookApproval
        }}
      />
    ),
    [theme, commands.loadSkillHookApprovals, commands.revokeSkillHookApproval]
  );

  return {
    backupSection,
    projectIndexSection,
    docSyncSection,
    sandboxStatusSection,
    secretStoreSection,
    languageServersSection,
    officePackSection,
    allowedCommandsSection,
    permissionRulesSection,
    projectHooksSection,
    skillHookApprovalsSection
  };
}
