/**
 * Settings dialog assembly: the capability-filtered Swift category registry
 * plus one pane per app-wide category (schema-driven sections with
 * IPC-backed slots and the bespoke panes). The project group's panes live in
 * `use-customize-surface.tsx`. `AppShellModal` only renders
 * `<SettingsView {...surface} />`.
 */

import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import type { ProviderName } from "../features/providers/provider-search.js";
import { useMemo, type ReactNode } from "react";
import type { AppCommands } from "./use-app-commands.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { ClientCapabilities } from "../domain/capabilities.js";
import type { ShellInspectorMode, ThemePreference } from "../application/app-shell-store.js";
import type { SettingsSections } from "./use-settings-sections.js";
import { availableSettingsCategories } from "../features/settings/settings-categories.js";
import {
  findSettingsSchema,
  type SettingsDeepLinkTarget
} from "../features/settings/settings-schema.js";
import {
  GenericSettingsSection,
  type SettingsSlot
} from "../features/settings/GenericSettingsSection.js";
import { ChatFolderRow } from "../features/settings/ChatFolderRow.js";
import { DefaultDesignSystemRow } from "../features/settings/DefaultDesignSystemRow.js";
import { ActiveToolsPane } from "./ActiveToolsPane.js";
import { PersonalizationSettings } from "../features/personalization/PersonalizationSettings.js";
import { AppearanceSettings } from "../features/settings/AppearanceSettings.js";
import { ShellSettings } from "../features/settings/ShellSettings.js";
import { WelcomeReplayCard } from "../features/settings/WelcomeReplayCard.js";
import { KeyboardSettings } from "../features/settings/KeyboardSettings.js";
import { VoiceSettings } from "../features/settings/VoiceSettings.js";
import { AutostartRow } from "../features/settings/AutostartRow.js";
import { BundledBrowserRow } from "../features/settings/BundledBrowserRow.js";
import { LanguageRow } from "../features/settings/LanguageRow.js";
import { MapLookupRow } from "../features/settings/MapLookupRow.js";
import { CompanionSettings } from "../features/settings/CompanionSettings.js";
import {
  companionBridgeAvailable,
  createCompanionBridge
} from "../infrastructure/tauri/companion-bridge.js";
import { createTrayBridge, trayBridgeAvailable } from "../infrastructure/tauri/tray-bridge.js";
import { AdvancedSettingsExtras } from "../features/settings/AdvancedSettingsExtras.js";
import { DiagnosticsCard } from "../features/settings/DiagnosticsCard.js";
import { OpenSourceLicensesCard } from "../features/settings/OpenSourceLicenses.js";
import { LiveDeveloperDiagnostics } from "./LiveDeveloperDiagnostics.js";
import type { SettingsCategory } from "../features/settings/SettingsView.js";
import type { SecretChange } from "../domain/settings-secret-patch.js";

export interface CredentialSetter {
  set: (field: string, value: string) => Promise<void>;
}

export interface SettingsProviders {
  list: () => Promise<Array<{ id: string; name: string }>>;
}

export interface SettingsSurfaceInput {
  theme: ThemeMode;
  commands: AppCommands;
  sections: SettingsSections;
  credentialBridge: CredentialSetter | null;
  capabilities: ClientCapabilities;
  themePreference: ThemePreference;
  onSelectTheme: (preference: ThemePreference) => void;
  inspectorMode: ShellInspectorMode;
  onSelectInspectorMode: (mode: ShellInspectorMode) => void;
  /** The Providers pane (full-bleed `ProvidersView`). */
  providersPane: ReactNode;
  /** The connected providers, so settings search can name them. */
  providerNames: ReadonlyArray<ProviderName>;
  onSelectCategory: (id: string) => void;
  /** Closes the window and replays the first-launch tour. */
  onShowWelcome: () => void;
  /** Push settings after a keyring write so the native layer injects secrets. */
  onSecretsChanged: (change?: SecretChange) => Promise<void> | void;
}

export interface SettingsSurface {
  categories: SettingsCategory[];
  sections: Record<string, ReactNode>;
  providerNames: ReadonlyArray<ProviderName>;
  /** Shared with the project panes (same record writer, secrets, floor). */
  deps: SchemaPaneDeps;
}

export interface SchemaPaneDeps {
  theme: ThemeMode;
  actions: SettingsRecordPort;
  sandboxRequired: boolean;
  onSecret: ((key: string, value: string) => Promise<void>) | null;
  /** Opens a Settings category (a schema `deeplink` or a note's link). */
  onNavigate?: (target: SettingsDeepLinkTarget) => void;
  /** Read-only host state for `source: "host"` conditions. */
  facts?: Record<string, unknown>;
}

/** One schema-driven pane (app category or project pane) with its slots. */
export function schemaPane(
  deps: SchemaPaneDeps,
  id: string,
  slots: Record<string, SettingsSlot> = {}
): ReactNode {
  const schema = findSettingsSchema(id);
  if (!schema) return null;
  return (
    <GenericSettingsSection
      key={id}
      mode={deps.theme}
      category={schema}
      actions={deps.actions}
      sandboxRequired={deps.sandboxRequired}
      slots={slots}
      {...(deps.onNavigate ? { onNavigate: deps.onNavigate } : {})}
      {...(deps.facts ? { facts: deps.facts } : {})}
      onSecret={deps.onSecret}
    />
  );
}

/** Settings writer shared by the app and project panes. */
export function useSettingsActions(commands: AppCommands): SchemaPaneDeps["actions"] {
  return useMemo(
    () => ({ load: commands.loadSettings, save: commands.saveSettings }),
    [commands.loadSettings, commands.saveSettings]
  );
}

export function useSettingsSurface(input: SettingsSurfaceInput): SettingsSurface {
  const { theme, commands, credentialBridge, capabilities, sections } = input;
  const settingsActions = useSettingsActions(commands);
  const { onSecretsChanged } = input;
  const onSecret = useMemo(
    () =>
      credentialBridge
        ? async (key: string, value: string): Promise<void> => {
            await credentialBridge.set(key, value);
            await onSecretsChanged({ changed: [key] });
          }
        : null,
    [credentialBridge, onSecretsChanged]
  );
  const trayBridge = useMemo(
    () => (trayBridgeAvailable() && capabilities.platform !== "macos" ? createTrayBridge() : null),
    [capabilities.platform]
  );
  const companionBridge = useMemo(
    () => (companionBridgeAvailable() ? createCompanionBridge() : null),
    []
  );
  const categories = useMemo(
    () =>
      availableSettingsCategories(capabilities).map((entry) => ({
        id: entry.id,
        label: entry.label,
        glyph: entry.glyph,
        searchTerms: entry.searchTerms
      })),
    [capabilities]
  );
  const deps: SchemaPaneDeps = {
    theme,
    actions: settingsActions,
    sandboxRequired: capabilities.osShellSandboxRequired,
    onSecret,
    onNavigate: (target) => input.onSelectCategory(target)
  };

  const paneSections: Record<string, ReactNode> = {
    providers: input.providersPane,
    general: schemaPane(deps, "general", {
      language: <LanguageRow mode={theme} />,
      autostart: <AutostartRow mode={theme} bridge={trayBridge} />,
      secretStore: sections.secretStoreSection,
      welcome: <WelcomeReplayCard mode={theme} onShow={input.onShowWelcome} />
    }),
    appearance: (
      <AppearanceSettings
        mode={theme}
        themePreference={input.themePreference}
        settingsActions={settingsActions}
        onSelectTheme={input.onSelectTheme}
      >
        <ShellSettings
          mode={theme}
          inspectorMode={input.inspectorMode}
          onSelectInspectorMode={input.onSelectInspectorMode}
        />
      </AppearanceSettings>
    ),
    personalization: <PersonalizationSettings mode={theme} actions={settingsActions} />,
    chats: schemaPane(deps, "chats", {
      chatFolder: (context) => <ChatFolderRow mode={theme} {...context} />,
      defaultDesignSystem: (context) => (
        <DefaultDesignSystemRow mode={theme} onLoad={commands.loadDesignSystems} {...context} />
      ),
      officePack: sections.officePackSection
    }),
    activeTools: <ActiveToolsPane mode={theme} actions={settingsActions} />,
    webSearch: schemaPane(deps, "webSearch", {
      bundledBrowser: <BundledBrowserRow mode={theme} />,
      mapLookup: ({ settings, update }) => (
        <MapLookupRow mode={theme} settings={settings} onSave={update} />
      )
    }),
    shell: schemaPane(deps, "shell", {
      allowedCommands: sections.allowedCommandsSection,
      permissionRules: sections.permissionRulesSection
    }),
    voice: <VoiceSettings mode={theme} readAloud={capabilities.readAloud} />,
    languageServers: sections.languageServersSection,
    backup: sections.backupSection,
    companion: (
      <CompanionSettings mode={theme} bridge={companionBridge} platform={capabilities.platform} />
    ),
    keyboard: <KeyboardSettings mode={theme} platform={capabilities.platform} />,
    advanced: schemaPane(deps, "advanced", {
      projectIndex: sections.projectIndexSection,
      reset: <AdvancedSettingsExtras mode={theme} actions={{ reset: commands.resetSettings }} />,
      developers: <LiveDeveloperDiagnostics mode={theme} />,
      about: (
        <>
          <DiagnosticsCard mode={theme} />
          <OpenSourceLicensesCard mode={theme} />
        </>
      )
    })
  };

  return { categories, sections: paneSections, deps, providerNames: input.providerNames };
}
