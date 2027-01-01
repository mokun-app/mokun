import { withSessionThinkingState } from "../../agent/store/agent-store-session-reducers.js";
import { appThinkingModeForModel, withThinkingPick } from "../../agent/thinking-mode-config.js";
import type { AppSettings } from "../../settings/app-settings.js";
import {
  applySettingsPatch,
  settingsPatchProblem,
  type SettingsPatch
} from "../../settings/settings-patch.js";
import { IpcRequestError } from "../ipc-request-error.js";
import {
  officePackRouteStatus,
  removeOfficePackRoute,
  startOfficePackInstall
} from "../office-pack-route.js";
import {
  normalizeChatThinkingModeForModel,
  resolveChatThinkingCapabilities
} from "../../models/chat-thinking-capabilities.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { buildChatToolSettingsCatalog } from "../../tools/chat-tool-settings-catalog.js";
import { addAllowedCommands, allowMcpTools } from "./settings-command-actions.js";
import {
  listProjectOverrides,
  listStandingGrants,
  revokeStandingGrants
} from "./standing-grant-actions.js";
import {
  editPermissionRule,
  getOsSandboxStatus,
  getPermissionRules,
  getProjectExtras,
  getProjectHooks,
  listSkillHookTrust,
  revokeSkillHookTrust,
  setupOsSandboxAction,
  switchProjectHook,
  trustHookSource,
  updateProjectHooks
} from "./settings-guard-actions.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcSwitchScope } from "../../contracts/switch-wire.js";
import { keepingRestoredGrants } from "./restored-grant-actions.js";
import { hostKeyHandoff } from "../../provider/host-key-handoff.js";
import { IPC_SETTINGS_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface SettingsProcessorContext {
  deps: IpcServerDeps;
  /** The snapshot derives fields from settings (the effective thinking level); a save moves no store, so it ships its own frame. */
  broadcastState(): void;
}

/** The chat project a settings call names; the deps validate it, a malformed value counts as none. */
function projectScope(params: unknown): { workspaceRoot?: string; scope?: IpcSwitchScope } {
  const { workspaceRoot, scope } = (params ?? {}) as { workspaceRoot?: unknown; scope?: unknown };
  return {
    ...(typeof workspaceRoot === "string" && workspaceRoot ? { workspaceRoot } : {}),
    ...(scope === "global" || scope === "project" ? { scope } : {})
  };
}

async function updateSettingsAction(
  deps: Pick<IpcServerDeps, "updateSettings">,
  params: unknown
): Promise<void> {
  const { settings } = params as { settings: AppSettings };
  if (!deps.updateSettings) {
    throw new Error("Settings update is not available in this runtime");
  }
  await deps.updateSettings(settings, writeOptions(params));
  // A whole-settings write is how an app hands over its keys; a patch says so with `hostKeys`.
  hostKeyHandoff.received();
}

/** The options both settings writes read from their params. */
function writeOptions(params: unknown) {
  const { replaceAllowedCommands, clearOverrides } = params as {
    replaceAllowedCommands?: boolean;
    clearOverrides?: unknown;
  };
  return {
    replaceAllowedCommands: replaceAllowedCommands === true,
    ...(Array.isArray(clearOverrides)
      ? { clearOverrides: clearOverrides.filter((key): key is string => typeof key === "string") }
      : {}),
    ...projectScope(params)
  };
}

async function patchSettingsAction(
  deps: Pick<IpcServerDeps, "patchSettings" | "store">,
  params: unknown
): Promise<void> {
  const { patch, hostKeys } = params as { patch: unknown; hostKeys?: boolean };
  const problem = settingsPatchProblem(patch);
  if (problem) throw new IpcRequestError(400, problem);
  if (!deps.patchSettings) throw new Error("Settings update is not available in this runtime");
  // A model or thinking pick answers for the caller's chat; focus may move while it is written.
  const chatStore = deps.store;
  await deps.patchSettings((current) => applySettingsPatch(current, patch as SettingsPatch), {
    ...writeOptions(params),
    chatStore
  });
  if (hostKeys === true) hostKeyHandoff.received();
}

async function setChatThinkingMode(
  deps: Pick<IpcServerDeps, "changeSettings" | "isDesignChat" | "store">,
  params: unknown
): Promise<{ success: boolean; reason?: string }> {
  const { mode, designModel, provider } = params as {
    mode: string;
    designModel?: string;
    provider?: string;
  };
  const trimmed = typeof mode === "string" ? mode.trim() : "";
  // Accept legacy fast/auto/deep and provider-declared level ids (off, high, …).
  if (!trimmed || trimmed.length > 32 || !/^[a-z0-9_-]+$/i.test(trimmed)) {
    return { success: false, reason: "invalid mode" };
  }
  // The start page picks for the design to come: no chat is touched.
  const modelId = designModel?.trim();
  if (modelId) {
    await deps.changeSettings?.((current) =>
      withThinkingPick(
        current,
        { modelId, provider: provider?.trim() || current.provider },
        trimmed,
        "design"
      )
    );
    return { success: true };
  }
  // A pick answers for this chat even when it equals the app setting, so
  // the level an agent run gave the chat goes either way.
  const chat = deps.store;
  chat.setState((prev) => withSessionThinkingState(prev, undefined));
  const state = chat.getState();
  const surface = deps.isDesignChat?.() ? "design" : "chat";
  await deps.changeSettings?.(
    (current) =>
      withThinkingPick(
        current,
        { modelId: state.activeModel, provider: state.activeProvider || current.provider },
        trimmed,
        surface
      ),
    { chatStore: chat }
  );
  return { success: true };
}

async function setModelAction(
  deps: Pick<IpcServerDeps, "changeSettings" | "getSettings" | "selectionStore" | "store">,
  params: unknown
) {
  const { model, provider } = params as { model: string; provider?: string };
  const nextModel = String(model ?? "").trim();
  const nextProvider = typeof provider === "string" ? provider.trim() : "";
  // The pick belongs to the chat this call names; focus may move while it is written. A bare
  // model id (no provider) comes from the default provider's catalog, so it runs there. The
  // app default below only seeds new chats.
  const chat = deps.store;
  const pickProvider = nextProvider || deps.getSettings?.()?.provider?.trim() || "";
  await deps.selectionStore.setDefaultModel(nextModel);
  chat.setState((prev) => ({
    ...prev,
    activeModel: nextModel,
    activeProvider: pickProvider || prev.activeProvider
  }));
  await deps.changeSettings?.(
    (current) => ({
      ...current,
      defaultModel: nextModel,
      ...(nextProvider ? { provider: nextProvider } : {})
    }),
    { chatStore: chat }
  );
  return { success: true };
}

type SettingsAction = (
  context: SettingsProcessorContext,
  params: unknown,
  method: string
) => unknown;

const SETTINGS_ACTIONS: Record<string, SettingsAction> = {
  setModel: ({ deps }, params) => setModelAction(deps, params),
  setChatThinkingMode: async (context, params) => {
    const result = await setChatThinkingMode(context.deps, params);
    if (result.success) context.broadcastState();
    return result;
  },
  getThinkingVariants: ({ deps }, params) => {
    const { modelId, provider } = (params ?? {}) as { modelId?: string; provider?: string };
    return resolveThinkingVariantsForIpc(deps, {
      ...(typeof modelId === "string" ? { modelId } : {}),
      ...(typeof provider === "string" ? { provider } : {})
    });
  },
  getSettings: ({ deps }, params) => deps.getSettings?.(projectScope(params)) ?? null,
  updateSettings: async (context, params) => {
    await updateSettingsAction(context.deps, params);
    context.broadcastState();
    return { success: true };
  },
  patchSettings: async (context, params) => {
    await patchSettingsAction(context.deps, params);
    context.broadcastState();
    return { success: true };
  },
  removeProvider: async (context, params) => {
    const { provider } = params as { provider: string };
    const id = typeof provider === "string" ? provider.trim() : "";
    if (!id) throw new Error("removeProvider requires a provider");
    if (!context.deps.removeProvider) {
      throw new Error("Removing a provider is not available in this runtime");
    }
    const { switchedTo } = await context.deps.removeProvider(id);
    context.broadcastState();
    return { ok: true, switchedTo };
  },
  resetSettings: async ({ deps }) => {
    if (!deps.resetSettings) throw new Error("Settings reset is not available in this runtime");
    return await deps.resetSettings();
  },
  getOsSandboxStatus: ({ deps }, params) => getOsSandboxStatus(deps, params),
  setupOsSandbox: ({ deps }) => setupOsSandboxAction(deps),
  listChatToolCatalog: ({ deps }) => {
    const settings = deps.getSettings?.();
    return buildChatToolSettingsCatalog(BUILTIN_TOOLS, {
      switchedOff: settings?.chatDisabledTools,
      pinnedOn: settings?.chatEnabledTools
    });
  },
  getOfficeRenderingPack: () => officePackRouteStatus(),
  installOfficeRenderingPack: () => startOfficePackInstall(),
  removeOfficeRenderingPack: () => removeOfficePackRoute(),
  getProjectHooks: ({ deps }) => getProjectHooks(deps),
  getProjectExtras: ({ deps }) => getProjectExtras(deps),
  updateProjectHooks: ({ deps }, params) => updateProjectHooks(deps, params),
  getPermissionRules: ({ deps }) => getPermissionRules(deps),
  addPermissionRule: ({ deps }, params, method) =>
    keepingRestoredGrants(deps, method, params, () => editPermissionRule(deps, method, params)),
  removePermissionRule: ({ deps }, params, method) =>
    keepingRestoredGrants(deps, method, params, () => editPermissionRule(deps, method, params)),
  trustHookSource: ({ deps }, params) => trustHookSource(deps, params),
  switchProjectHook: ({ deps }, params) => switchProjectHook(deps, params),
  listSkillHookTrust: ({ deps }) => listSkillHookTrust(deps),
  revokeSkillHookTrust: ({ deps }, params) => revokeSkillHookTrust(deps, params),
  addAllowedCommands: ({ deps }, params) => addAllowedCommands(deps, params),
  allowMcpTools: ({ deps }, params) => allowMcpTools(deps, params),
  listStandingGrants: ({ deps }, params) => listStandingGrants(deps, params),
  revokeStandingGrants: ({ deps }, params) => revokeStandingGrants(deps, params),
  listProjectOverrides: ({ deps }) => listProjectOverrides(deps)
};

export async function handleSettingsAction(
  context: SettingsProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_SETTINGS_METHODS.has(method as IpcMethod)) return { handled: false };
  if (!Object.hasOwn(SETTINGS_ACTIONS, method)) return { handled: false };
  return { handled: true, result: await SETTINGS_ACTIONS[method]!(context, params, method) };
}

function resolveThinkingVariantsForIpc(
  deps: Pick<IpcServerDeps, "getReasoningCapability" | "getSettings" | "store">,
  params: { modelId?: string; provider?: string }
) {
  const settings = deps.getSettings?.();
  const state = deps.store.getState();
  const modelId =
    (typeof params.modelId === "string" && params.modelId.trim()) ||
    state.activeModel ||
    settings?.defaultModel ||
    "";
  const provider =
    (typeof params.provider === "string" && params.provider.trim()) ||
    state.activeProvider ||
    settings?.provider ||
    undefined;
  const discovered = modelId ? deps.getReasoningCapability?.(modelId) : undefined;
  return {
    ...resolveChatThinkingCapabilities(modelId || "unknown", discovered, provider),
    designLevelId: normalizeChatThinkingModeForModel(
      appThinkingModeForModel(settings ?? {}, { modelId, provider }, "design"),
      modelId || "unknown",
      discovered,
      provider
    )
  };
}
