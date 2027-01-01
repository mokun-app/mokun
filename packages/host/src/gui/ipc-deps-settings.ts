import {
  APP_CONSENT_DEFAULT_KEYS,
  PROVIDER_REGISTRY,
  providerFieldLayout,
  customEndpointFields,
  chatgptPlanSession,
  customProviderWireId,
  listCustomProviderSlots,
  LEGACY_CUSTOM_SLOT_ID,
  allowShippedEverywhere,
  buildResetSettings,
  keepShippedInside,
  defaultProviderId,
  removeProviderFromSettings,
  describeProjectHooks,
  saveTrustedProjectHooksJson,
  switchProjectHook,
  trustHookSource,
  describeProjectExtras,
  NO_PROJECT_EXTRAS,
  createRecentCommandsStore,
  loadCommandFiles,
  listSkillHookApprovals,
  revokeSkillHookApproval,
  type AppSettings,
  type IpcServerDeps
} from "@mokun/runtime";
import { permissionRulesIpcDeps } from "./permission-settings-wiring.js";
import { listSkillRows } from "./ipc-deps-skills.js";
import { setupShareIpcDeps } from "./setup-share-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { clearSwitchOverrides } from "@mokun/runtime";
import { connectedProvidersFor } from "./connected-providers-wiring.js";
import { localLibraryFor } from "./local-library-wiring.js";
import { projectSettingsFor, projectSettingsRoot, switchOverrideRoot } from "@mokun/runtime";
import { applyKnowledgeSwitches } from "./project-knowledge-wiring.js";
import { standingGrantsPort } from "./standing-grants-wiring.js";
import { enqueueSettingsWrite, type SettingsUpdater } from "./settings-apply.js";

type SettingsCallOptions = Parameters<NonNullable<IpcServerDeps["updateSettings"]>>[1];
type ClientWriteOptions = Parameters<NonNullable<IpcServerDeps["patchSettings"]>>[1];

/**
 * The project folder a settings call stores its project-scoped keys for;
 * undefined is the app. A named chat project is a project unless the call says
 * `scope: "global"`; the shared space and the code workspace are a project
 * only when the call says `scope: "project"`.
 */
function settingsProject(ctx: GuiRuntimeContext, options: SettingsCallOptions): string | undefined {
  if (options?.scope === "global") return undefined;
  if (options?.scope !== "project") return projectSettingsRoot(ctx, options?.workspaceRoot);
  const project = switchOverrideRoot(ctx, explicitProjectRoot(ctx, options.workspaceRoot));
  if (!project) throw new Error('scope "project" needs the project it belongs to (workspaceRoot)');
  return project;
}

/** A code runtime serves one project: `scope: "project"` without a root is that workspace. */
function explicitProjectRoot(ctx: GuiRuntimeContext, root: string | undefined): string | undefined {
  return root || (ctx.isChatMode ? undefined : ctx.workspaceRoot);
}

function providerFieldRows(meta: (typeof PROVIDER_REGISTRY)[keyof typeof PROVIDER_REGISTRY]) {
  const layout = providerFieldLayout(meta);
  if (layout.fields.length === 0) return {};
  return {
    credentialFields: layout.fields,
    ...(layout.notice ? { providerNotice: layout.notice } : {})
  };
}

function listProviderRows(ctx: GuiRuntimeContext) {
  const settings = ctx.settings;
  const live = defaultProviderId(settings);
  const registry = Object.values(PROVIDER_REGISTRY).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    isLocal: p.isLocal,
    requiresApiKey: p.requiresApiKey,
    defaultBaseUrl: p.defaultBaseUrl,
    docsUrl: p.docsUrl ?? null,
    isActive: live === p.id || (p.id === "custom" && live === "custom"),
    ...(p.keyedCredentials ? { keyedCredentials: true } : {}),
    ...(p.signIn ? { signIn: p.signIn } : {}),
    ...(p.baseUrlChoices ? { baseUrlChoices: p.baseUrlChoices } : {}),
    ...providerFieldRows(p)
  }));
  const extras = listCustomProviderSlots(settings)
    .filter((slot) => slot.id !== LEGACY_CUSTOM_SLOT_ID)
    .map((slot) => {
      const id = customProviderWireId(slot.id);
      return {
        id,
        name: slot.name || "Custom",
        description: "Any OpenAI-compatible endpoint",
        isLocal: false,
        requiresApiKey: false,
        defaultBaseUrl: slot.baseUrl,
        docsUrl: null as string | null,
        isActive: live === id,
        credentialFields: customEndpointFields(id)
      };
    });
  return { providers: [...registry, ...extras] };
}

/**
 * What a write for the app may carry. Loosening what commands may do in every
 * project is a decision a client names the app for; a whole object without a
 * scope (an import, an older copy) only happens to hold the keys.
 */
function appWrite(
  ctx: GuiRuntimeContext,
  settings: AppSettings,
  options: ClientWriteOptions
): AppSettings {
  if (options?.scope === "global") return settings;
  const kept = APP_CONSENT_DEFAULT_KEYS.map((key) => [key, ctx.settings[key]]);
  return { ...settings, ...(Object.fromEntries(kept) as Partial<AppSettings>) };
}

/** The reset object applied, with the consents to looser commands that are stored beside it. */
async function applyReset(
  ctx: GuiRuntimeContext,
  settingsUpdater: SettingsUpdater,
  next: AppSettings
): Promise<void> {
  await settingsUpdater.applySettingsUpdate(next, { replaceAllowedCommands: true });
  keepShippedInside(ctx.configDir);
  // The open project's own choices for commands go too; the others keep what was set for them.
  clearSwitchOverrides(ctx, ctx.workspaceRoot, APP_CONSENT_DEFAULT_KEYS);
}

/** Reading and writing the settings object, its writes in one queue. */
function settingsWriteIpcDeps(
  ctx: GuiRuntimeContext,
  settingsUpdater: SettingsUpdater
): Pick<
  IpcServerDeps,
  | "changeSettings"
  | "allowShippedEverywhere"
  | "getSettings"
  | "updateSettings"
  | "patchSettings"
  | "resetSettings"
  | "removeProvider"
> {
  const enqueueUpdate = (apply: () => Promise<void>): Promise<void> =>
    enqueueSettingsWrite(ctx, apply);
  /** The queued half both client writes share; `next` is read once the earlier writes are done. */
  const writeSettings = (next: () => AppSettings, options: ClientWriteOptions): Promise<void> => {
    const project = settingsProject(ctx, options);
    return enqueueUpdate(async () => {
      const settings = next();
      await (project
        ? settingsUpdater.applyProjectSettingsUpdate(project, settings, options)
        : settingsUpdater.applySettingsUpdate(appWrite(ctx, settings, options), options));
      // After the save: a cleared override must not be stored again by the settings it came with.
      if (project && options?.clearOverrides?.length) {
        const changed = clearSwitchOverrides(ctx, project, options.clearOverrides);
        await applyKnowledgeSwitches(ctx, changed);
      }
    });
  };
  return {
    changeSettings: (change, options) => settingsUpdater.changeSettings(change, options),
    allowShippedEverywhere: (prefixes) => allowShippedEverywhere(ctx.configDir, prefixes),
    getSettings: (options) => {
      settingsUpdater.syncInMemorySettingsFromGlobalProvider();
      const root =
        options?.scope === "global"
          ? undefined
          : options?.scope === "project"
            ? explicitProjectRoot(ctx, options.workspaceRoot)
            : options?.workspaceRoot;
      return { ...projectSettingsFor(ctx, root) };
    },
    updateSettings: (nextSettings, options) => writeSettings(() => nextSettings, options),
    patchSettings: (change, options) => {
      const project = settingsProject(ctx, options);
      return writeSettings(() => {
        settingsUpdater.syncInMemorySettingsFromGlobalProvider();
        return change(project ? { ...projectSettingsFor(ctx, project) } : ctx.settings);
      }, options);
    },
    resetSettings: async () => {
      const next = buildResetSettings(ctx.settings);
      await enqueueUpdate(() => applyReset(ctx, settingsUpdater, next));
      return { ...ctx.settings };
    },
    removeProvider: async (provider) => {
      let switchedTo: { provider: string; model: string } | null = null;
      await enqueueUpdate(async () => {
        settingsUpdater.syncInMemorySettingsFromGlobalProvider();
        const before = ctx.settings;
        await settingsUpdater.applySettingsUpdate(removeProviderFromSettings(before, provider));
        const live = {
          provider: defaultProviderId(ctx.settings),
          model: (ctx.settings.defaultModel ?? "").trim()
        };
        const moved =
          live.provider !== defaultProviderId(before) ||
          live.model !== (before.defaultModel ?? "").trim();
        switchedTo = moved && live.provider && live.model ? live : null;
      });
      return { switchedTo };
    }
  };
}

/** Project hooks, custom commands and the user's consent to the hooks skills bring. */
function hookAndCommandIpcDeps(
  ctx: GuiRuntimeContext
): Pick<
  IpcServerDeps,
  | "getProjectHooks"
  | "getProjectExtras"
  | "listCommandFiles"
  | "listRecentCommands"
  | "updateProjectHooks"
  | "trustHookSource"
  | "switchProjectHook"
  | "listSkillHookTrust"
  | "revokeSkillHookTrust"
> {
  return {
    getProjectHooks: () => describeProjectHooks(ctx.configDir, ctx.workspaceRoot),
    getProjectExtras: () =>
      ctx.isChatMode
        ? NO_PROJECT_EXTRAS
        : describeProjectExtras({
            configDir: ctx.configDir,
            workspaceRoot: ctx.workspaceRoot,
            skills: listSkillRows(ctx, undefined).filter((skill) => skill.scope === "project")
              .length
          }),
    listCommandFiles: () =>
      ctx.isChatMode
        ? []
        : loadCommandFiles({ workspaceRoot: ctx.workspaceRoot, configDir: ctx.configDir }),
    listRecentCommands: () => createRecentCommandsStore(ctx.configDir).list(),
    // A Settings save is the user's consent to exactly the saved hooks config
    // (local clients only — `updateProjectHooks` is high-risk for companions).
    updateProjectHooks: (json: string) => {
      const payload = saveTrustedProjectHooksJson(ctx.configDir, ctx.workspaceRoot, json);
      ctx.hookRunner?.reload();
      return payload;
    },
    // The local user allowed the hooks they were shown.
    trustHookSource: (source) => {
      const payload = trustHookSource(ctx.configDir, ctx.workspaceRoot, source);
      ctx.hookRunner?.reload();
      return payload;
    },
    switchProjectHook: (change) => {
      const payload = switchProjectHook(ctx.configDir, ctx.workspaceRoot, change);
      ctx.hookRunner?.reload();
      return payload;
    },
    // Skill-hook approvals live in the user's config dir, keyed by the hook
    // runner's workspace (revoke is high-risk for companions).
    listSkillHookTrust: () => listSkillHookApprovals(ctx.workspaceRoot, ctx.configDir),
    revokeSkillHookTrust: (skillId: string) =>
      revokeSkillHookApproval(ctx.workspaceRoot, skillId, ctx.configDir)
  };
}

/** Settings reads and serialized updates, providers, project hooks, permission rules, setup share. */
export function settingsIpcDeps(
  ctx: GuiRuntimeContext,
  settingsUpdater: SettingsUpdater
): Pick<
  IpcServerDeps,
  | "getSettings"
  | "updateSettings"
  | "patchSettings"
  | "changeSettings"
  | "allowShippedEverywhere"
  | "standingGrants"
  | "resetSettings"
  | "removeProvider"
  | "gatewayForProvider"
  | "discoverProviderModels"
  | "revalidateProviderCatalogs"
  | "getProjectHooks"
  | "getProjectExtras"
  | "listCommandFiles"
  | "listRecentCommands"
  | "updateProjectHooks"
  | "trustHookSource"
  | "switchProjectHook"
  | "listSkillHookTrust"
  | "revokeSkillHookTrust"
  | "listProviders"
  | "chatgptPlan"
  | "getPermissionRules"
  | "editPermissionRule"
  | "setupShare"
  | "claudePlugins"
  | "localLibrary"
> {
  return {
    localLibrary: localLibraryFor(ctx, settingsUpdater),
    ...settingsWriteIpcDeps(ctx, settingsUpdater),
    standingGrants: standingGrantsPort(ctx, settingsUpdater),
    gatewayForProvider: (provider: string) => ctx.roleGateways.gatewayForProvider(provider),
    discoverProviderModels: async (provider: string) =>
      (await ctx.modelDiscovery.discover({ provider, trigger: "explicit" })).models,
    revalidateProviderCatalogs: () => {
      void ctx.modelDiscovery.revalidateOnOpen(
        connectedProvidersFor(ctx).map((row) => row.provider),
        { automatic: ctx.settings.autoRefreshModels !== false }
      );
    },
    ...hookAndCommandIpcDeps(ctx),
    ...permissionRulesIpcDeps(ctx),
    ...setupShareIpcDeps(ctx),
    listProviders: () => listProviderRows(ctx),
    chatgptPlan: chatgptPlanSession()
  };
}
