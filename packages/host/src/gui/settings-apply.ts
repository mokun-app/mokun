// ── Settings update pipeline ────────────────────────────────────────────────
// Applies a settings patch from the GUI/companion: persists it, re-syncs every
// dependent subsystem (provider gateway, MCP, project knowledge, skills, web
// search, docsync), and hot-swaps only what actually changed. Also pulls the
// app-wide provider slice into a warm-pool process before it serves settings.
import { isDeepStrictEqual } from "node:util";

import {
  WebSearch,
  createGateway,
  GLOBAL_PROJECT_DEFAULT_KEYS,
  declareEnabledModelOverrides,
  defaultMainModelPick,
  hasSelectedProvider,
  loadAllowedCommands,
  loadGlobalProviderSettings,
  mergeGlobalProviderSettings,
  noteSuppressedError,
  normalizePersonalization,
  personalizationOf,
  providerConnectionChanged,
  resolveAllowedCommandsForSettingsUpdate,
  updateAllowedCommands,
  pickGlobalProjectDefaults,
  saveGlobalProviderSettings,
  settingsAreEquivalent,
  updateGlobalProjectDefaults,
  withSessionThinkingState,
  withStoredProviderKeys,
  type AppSettings
} from "@mokun/runtime";

import { syncKnowledgeIndex } from "./project-knowledge-wiring.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { applyAgentsPauseChange } from "@mokun/runtime";
import { reapplyAppDefault } from "@mokun/runtime";
import { refreshedProjects } from "@mokun/runtime";
import { applySwitchEffects } from "@mokun/runtime";
import {
  changedProjectScopedSettings,
  persistProjectSettingsFor,
  pickProjectScopedSettings,
  projectSettingsRoot
} from "@mokun/runtime";
import { withProviderListInvariants } from "./provider-list-invariants.js";
import { refreshContextWindowMeter } from "@mokun/runtime";

interface ApplyOptions {
  replaceAllowedCommands?: boolean;
  /** The chat a model or thinking pick in this write was made in; absent is the focused one. */
  chatStore?: GuiRuntimeContext["store"];
}

/** One write queue per runtime, keyed by what every view of its context shares. */
const settingsQueues = new WeakMap<object, Promise<void>>();

/** Runs a settings write after those already asked for, whichever client or route asked. */
export function enqueueSettingsWrite(
  ctx: GuiRuntimeContext,
  apply: () => Promise<void>
): Promise<void> {
  const key: object = ctx.sessionHost ?? ctx;
  const run = (settingsQueues.get(key) ?? Promise.resolve()).then(apply);
  settingsQueues.set(
    key,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

export interface SettingsUpdater {
  applySettingsUpdate: (nextSettings: AppSettings, options?: ApplyOptions) => Promise<void>;
  /**
   * A write of a few keys: `change` derives the whole object from the settings as they are once
   * every write asked for earlier is done, so it cannot bring back an older value of another key.
   */
  changeSettings: (
    change: (current: AppSettings) => AppSettings,
    options?: ApplyOptions
  ) => Promise<void>;
  /** Pull latest app-wide provider selection into this process (warm runtime pool). */
  syncInMemorySettingsFromGlobalProvider: () => void;
  /**
   * A save made for the chat project at `root`: its project-scoped keys are
   * stored for that project alone and take effect where the project is read
   * per chat; every other key applies as `applySettingsUpdate` does. The
   * process-wide effects of a project-scoped key (shared MCP stack, skill
   * catalog, knowledge index) stay with the process root's own value.
   */
  applyProjectSettingsUpdate: (
    root: string,
    nextSettings: AppSettings,
    options?: { replaceAllowedCommands?: boolean }
  ) => Promise<void>;
}

/**
 * The cached catalog belongs to the old connection; the reply is shown through
 * the catalog status row. No chosen provider, no fetch.
 */
function refetchCatalog(ctx: GuiRuntimeContext): void {
  // A provider whose key was turned away is asked again: the key may be the one just saved.
  const rejected = ctx.modelDiscovery
    .statusRows()
    .filter((row) => !row.isDefault && ctx.modelDiscovery.authRejected(row.provider));
  for (const { provider } of rejected) {
    void ctx.modelDiscovery.discover({ provider, trigger: "explicit" }).catch((error: unknown) => {
      noteSuppressedError("settings-apply.model-catalog", error, "best-effort");
    });
  }
  if (!hasSelectedProvider(ctx.settings)) return;
  void ctx.modelDiscovery.discover({ trigger: "explicit" }).catch((error: unknown) => {
    noteSuppressedError("settings-apply.model-catalog", error, "best-effort");
  });
}

/** The provider connection changed: a gateway for the new one, its roles and catalog rebuilt. */
function swapGateway(ctx: GuiRuntimeContext): void {
  try {
    ctx.activeGateway = createGateway(ctx.settings);
    ctx.roleGateways.invalidate();
    refetchCatalog(ctx);
  } catch (err) {
    ctx.reportError("provider", err);
  }
}

/** The app default design system (or the switch that lets chats use it) changed: the records that follow it take the new one. */
function refreshDesignDefaultFollowers(
  ctx: GuiRuntimeContext,
  previous: AppSettings,
  next: AppSettings
): void {
  if (
    previous.defaultDesignSystem === next.defaultDesignSystem &&
    previous.designEverywhere === next.designEverywhere
  ) {
    return;
  }
  refreshedProjects(ctx, reapplyAppDefault(ctx.configDir), undefined);
}

/**
 * A save for the project folder `root`: a chat project stores every project-scoped
 * key it changed; the process root (the shared space, the code workspace) stores
 * only an override of the app's switches and applies every other key as the
 * app-scope save does.
 */
async function saveProjectScopedUpdate(
  ctx: GuiRuntimeContext,
  applySettingsUpdate: SettingsUpdater["applySettingsUpdate"],
  root: string,
  nextSettings: AppSettings,
  options: { replaceAllowedCommands?: boolean } | undefined
): Promise<void> {
  const managed = projectSettingsRoot(ctx, root) !== undefined;
  const pick = managed ? pickProjectScopedSettings : pickGlobalProjectDefaults;
  const changed = changedProjectScopedSettings(ctx, root, pick(nextSettings));
  // The process-wide effects follow the process root's own values.
  await applySettingsUpdate({ ...nextSettings, ...pick(ctx.settings) }, options);
  if (Object.keys(changed).length === 0) return;
  persistProjectSettingsFor(ctx, root, changed);
  applySwitchEffects(ctx, root, Object.keys(changed));
  if ("projectKnowledgeEnabled" in changed) await syncKnowledgeIndex(ctx);
  if ("projectKnowledgeEnabled" in changed || "projectRerankerEnabled" in changed) {
    ctx.projectKnowledgeFreshness?.sourcesChanged();
  }
}

function syncInMemorySettingsFromGlobalProvider(ctx: GuiRuntimeContext): void {
  const allowedCommands = loadAllowedCommands(ctx.configDir);
  if (!isDeepStrictEqual(ctx.settings.allowedCommands, allowedCommands)) {
    ctx.settings = { ...ctx.settings, allowedCommands };
  }
  const globalSlice = loadGlobalProviderSettings(ctx.configDir);
  if (Object.keys(globalSlice).length === 0) return;
  const previous = ctx.settings;
  const merged = mergeGlobalProviderSettings(ctx.settings, globalSlice, {
    preserveNonEmptySecrets: true
  });
  if (settingsAreEquivalent(previous, merged)) return;
  ctx.settings = merged;
  if (providerConnectionChanged(previous, ctx.settings)) {
    swapGateway(ctx);
  }
  // Another runtime changed the app default: it seeds new chats here, but
  // never retargets this process's open chat (the pick is the chat's own).
  if (ctx.settings.defaultModel && ctx.settings.defaultModel !== previous.defaultModel) {
    void ctx.selectionStore.setDefaultModel(ctx.settings.defaultModel);
  }
}

/** Fills blank credentials from the user's stored ones and connects with them. */
export function takeProviderKeys(
  ctx: GuiRuntimeContext,
  keys: Record<string, string>
): Promise<void> {
  return enqueueSettingsWrite(ctx, () => {
    const previous = ctx.settings;
    ctx.settings = withStoredProviderKeys(previous, keys);
    if (providerConnectionChanged(previous, ctx.settings)) swapGateway(ctx);
    return Promise.resolve();
  });
}

/**
 * Keys the runtime or a narrower route moves (the last chat, the memory offer,
 * write review, a project's off-lists, memory links, `setAgentsPaused`,
 * `setChatThinkingMode`, the speech routes): a client that does not model one
 * must not erase it with a whole-settings save; an explicit value (an empty
 * list) changes it.
 */
const ROUTE_OWNED_SETTING_KEYS = [
  "activeSessionId",
  "chatSpaceMemoryOffered",
  "writeReviewMode",
  "projectDisabledMcpServers",
  "projectDisabledSkills",
  "memoryLinks",
  "agentsPaused",
  "chatThinkingModeByModel",
  "speechTermsAcceptedVersion",
  "speechVoiceId",
  "speechSpeed"
] as const satisfies ReadonlyArray<keyof AppSettings>;

function keepRouteOwnedSettings(
  merged: AppSettings,
  next: AppSettings,
  previous: AppSettings
): void {
  for (const key of ROUTE_OWNED_SETTING_KEYS) {
    if (next[key] === undefined && previous[key] !== undefined) {
      Object.assign(merged, { [key]: previous[key] });
    }
  }
}

/**
 * A write carries the whole settings object: a key it lacks is removed, so
 * merging cannot stand in for the caller. A patch or an empty object lacks
 * `provider`, which every whole object has (empty until one is chosen).
 */
function assertWholeSettings(next: AppSettings | undefined): void {
  if (typeof next?.provider !== "string") {
    throw new Error("updateSettings takes the whole settings object, not a part of it");
  }
}

/** The whole object a write leads to: allowlist, personalization, route-owned keys and provider lists settled. */
function mergeSettingsWrite(
  ctx: GuiRuntimeContext,
  previous: AppSettings,
  nextSettings: AppSettings,
  options: ApplyOptions
): AppSettings {
  const merged: AppSettings = {
    ...nextSettings,
    allowedCommands: resolveAllowedCommandsForSettingsUpdate(
      previous.allowedCommands,
      nextSettings.allowedCommands,
      options.replaceAllowedCommands === true
    )
  };
  // Personalization: omitted fields keep their value; a sent value is validated here.
  Object.assign(merged, normalizePersonalization(merged, personalizationOf(previous)));
  keepRouteOwnedSettings(merged, nextSettings, previous);
  Object.assign(merged, withProviderListInvariants(ctx, merged, previous));
  return merged;
}

/** Stores what changed; returns the app switches this write moved. */
function persistSettingsWrite(
  ctx: GuiRuntimeContext,
  previous: AppSettings,
  merged: AppSettings
): Array<(typeof GLOBAL_PROJECT_DEFAULT_KEYS)[number]> {
  // Only the app's switches that changed: a client's older copy of the others must not undo another runtime's.
  const switchChanges = GLOBAL_PROJECT_DEFAULT_KEYS.filter(
    (key) => !isDeepStrictEqual(previous[key], merged[key])
  );
  if (switchChanges.length > 0) {
    updateGlobalProjectDefaults(
      ctx.configDir,
      pickGlobalProjectDefaults(Object.fromEntries(switchChanges.map((key) => [key, merged[key]])))
    );
  }
  saveGlobalProviderSettings(ctx.configDir, ctx.settings);
  updateAllowedCommands(ctx.configDir, previous.allowedCommands, merged.allowedCommands);
  ctx.persistProjectSettingsOrThrow(ctx.settings);
  return switchChanges;
}

/** Carries a model or thinking pick made in this write into the chat it was made in. */
function retargetChatPick(
  ctx: GuiRuntimeContext,
  store: GuiRuntimeContext["store"],
  previous: AppSettings
): void {
  // A provider/model change made from THIS client (composer pick or the
  // Settings provider card) retargets the chat it was made in; other chats
  // keep their own pick, and new chats start from the new default.
  if (
    ctx.settings.defaultModel &&
    (ctx.settings.defaultModel !== previous.defaultModel ||
      previous.provider !== ctx.settings.provider)
  ) {
    const pick = defaultMainModelPick(ctx.settings);
    store.setState((prev) => ({
      ...prev,
      activeModel: pick.model,
      activeProvider: pick.provider
    }));
  }
  // A thinking level picked in this client answers for the chat it was picked in,
  // replacing the level an agent run gave it.
  if (previous.chatThinkingMode !== ctx.settings.chatThinkingMode) {
    store.setState((prev) => withSessionThinkingState(prev, undefined));
  }
}

/** Hands the changed settings to the gateway, web search and the live context meters. */
async function reconnectProviders(ctx: GuiRuntimeContext, previous: AppSettings): Promise<void> {
  // Hot-swap the gateway only when provider identity/credentials change.
  const connectionChanged = providerConnectionChanged(previous, ctx.settings);
  if (connectionChanged) {
    swapGateway(ctx);
  }
  ctx.gateway.updateConfig({
    requestTimeoutMs: ctx.settings.requestTimeoutMs,
    maxRetries: ctx.settings.maxRetries
  });
  ctx.webSearchInstance = new WebSearch(ctx.webSearchOptionsFromSettings());
  // Window settings / credentials may have changed without a pick change.
  for (const scope of ctx.sessionHost.liveScopes()) {
    await refreshContextWindowMeter(ctx, scope.store, { force: connectionChanged });
  }
}

/** One settings write, applied: stored, then every subsystem it moves brought up to date. */
async function applyWholeSettings(
  ctx: GuiRuntimeContext,
  nextSettings: AppSettings,
  options: ApplyOptions = {}
): Promise<void> {
  assertWholeSettings(nextSettings);
  // The chat the pick was made in: focus may move while the awaits below run.
  const store = options.chatStore ?? ctx.store;
  const previous = ctx.settings;
  const merged = mergeSettingsWrite(ctx, previous, nextSettings, options);

  // restoreSettingsToNode always round-trips; skip disk/gateway churn when
  // Keychain + preferences are already in sync with this process.
  if (options.replaceAllowedCommands !== true && settingsAreEquivalent(previous, merged)) {
    return;
  }

  ctx.settings = merged;
  ctx.keepProviderKeys?.(previous, merged);
  const switchChanges = persistSettingsWrite(ctx, previous, merged);
  refreshDesignDefaultFollowers(ctx, previous, merged);
  applyAgentsPauseChange(ctx, previous.agentsPaused === true, merged.agentsPaused === true);
  ctx.syncNpmIgnoreScriptsEnv(ctx.settings);
  declareEnabledModelOverrides(ctx.settings);
  await syncKnowledgeIndex(ctx);
  if (ctx.settings.defaultModel && ctx.settings.defaultModel !== previous.defaultModel) {
    await ctx.selectionStore.setDefaultModel(ctx.settings.defaultModel);
  }
  retargetChatPick(ctx, store, previous);
  ctx.applySemanticMemorySetting();
  ctx.applyMemoryFeatureSetting();
  // A code workspace's read-only memory links reach its injector live.
  if (
    !ctx.isChatMode &&
    JSON.stringify(previous.memoryLinks ?? []) !== JSON.stringify(ctx.settings.memoryLinks ?? [])
  ) {
    await ctx.projects.refresh(ctx.workspaceRoot);
  }
  await reconnectProviders(ctx, previous);
  ctx.docsyncController.toggleEnabled(ctx.settings.docSyncEnabled);
  // The app's switches moved: every project that still follows them re-applies.
  applySwitchEffects(ctx, undefined, switchChanges);
}

export function createSettingsUpdater(ctx: GuiRuntimeContext): SettingsUpdater {
  const applySettingsUpdate: SettingsUpdater["applySettingsUpdate"] = (nextSettings, options) =>
    applyWholeSettings(ctx, nextSettings, options);

  const applyProjectSettingsUpdate: SettingsUpdater["applyProjectSettingsUpdate"] = (
    root,
    nextSettings,
    options
  ) => saveProjectScopedUpdate(ctx, applySettingsUpdate, root, nextSettings, options);

  const changeSettings: SettingsUpdater["changeSettings"] = (change, options) =>
    enqueueSettingsWrite(ctx, () => {
      syncInMemorySettingsFromGlobalProvider(ctx);
      return applySettingsUpdate(change(ctx.settings), options);
    });

  return {
    applySettingsUpdate,
    changeSettings,
    syncInMemorySettingsFromGlobalProvider: () => syncInMemorySettingsFromGlobalProvider(ctx),
    applyProjectSettingsUpdate
  };
}
