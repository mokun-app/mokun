// ── Settings load + provider gateway bootstrap ──────────────────────────────
// Loads persisted settings (merging the app-wide provider slice + per-workspace
// overrides), builds the hot-swappable provider gateway, and syncs the shared
// model-selection store. Must run after `ctx.selectionStore` is constructed.
import path from "node:path";

import {
  ModelDiscoveryService,
  OpenAICompatibleGateway,
  openKnowledgeIndex,
  RoleGatewayRegistry,
  UnselectedProviderGateway,
  createGateway,
  declareEnabledModelOverrides,
  defaultProviderId,
  defaultSettings,
  forwardingGateway,
  loadGlobalAllowedCommands,
  loadProjectSettings,
  resolveGlobalProjectDefaults,
  mergeAllowedCommands,
  resolveSettingsWithGlobalProvider,
  saveProjectSettings,
  saveProjectSettingsOrThrow,
  stripGlobalProviderSettings,
  type AppSettings
} from "@mokun/runtime";

import { buildProjectKnowledgeConfig, knowledgeDocumentCacheDir } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** `ctx.settings`: the workspace's file, the app-wide provider slice and allowlist over it. */
function loadBootSettings(ctx: GuiRuntimeContext): void {
  // The Settings window's slice (provider, models, app preferences) is
  // app-wide in Application Support; what Customize shows stays per workspace
  // in .mokun/settings.json. The shell allowlist is app-wide in its own file.
  const projectFile = loadProjectSettings(ctx.workspaceRoot, ctx.configDir);
  ctx.settings = {
    ...resolveSettingsWithGlobalProvider(ctx.configDir, {
      ...defaultSettings,
      ...projectFile
    }),
    // The process root is a project like the others: its own override of these
    // is read by `projectSettingsFor`, the process value is the app's.
    ...resolveGlobalProjectDefaults(ctx.configDir)
  };
  // The shell allowlist is app-wide only: a project file never feeds it.
  ctx.settings.allowedCommands = mergeAllowedCommands(
    defaultSettings.allowedCommands,
    loadGlobalAllowedCommands(ctx.configDir),
    ["cd"]
  );
}

/** The two ways a settings object goes back to the workspace's file. */
function wireSettingsPersistence(ctx: GuiRuntimeContext): void {
  const projectOnly = (next: AppSettings): AppSettings => {
    const stripped = stripGlobalProviderSettings(next);
    delete (stripped as Partial<AppSettings>).allowedCommands;
    return stripped;
  };
  ctx.persistProjectSettings = (next: AppSettings): void => {
    saveProjectSettings(ctx.workspaceRoot, projectOnly(next), ctx.configDir);
  };
  ctx.persistProjectSettingsOrThrow = (next: AppSettings): void => {
    saveProjectSettingsOrThrow(ctx.workspaceRoot, projectOnly(next), ctx.configDir);
  };
}

/** The boot gateway; a setup the settings cannot build falls back to the environment's. */
function initialGateway(settings: AppSettings): ReturnType<typeof createGateway> {
  // ── Provider gateway (hot-swappable) ─────────────────────────────────────
  // Build the initial gateway from persisted settings before model discovery or
  // generation can run. Swift later re-sends Keychain-backed API keys, but the
  // selected provider/base URL must be correct from process start.
  try {
    return createGateway(settings);
  } catch (err) {
    console.error("[gui-server] initial provider setup failed, falling back to defaults:", err);
    const envBaseUrl = process.env.MOKUN_BASE_URL;
    return envBaseUrl
      ? new OpenAICompatibleGateway({
          baseUrl: envBaseUrl,
          apiKey: process.env.MOKUN_API_KEY ?? "lm-studio",
          requestTimeoutMs: Number(
            process.env.MOKUN_REQUEST_TIMEOUT_MS ?? defaultSettings.requestTimeoutMs
          ),
          maxRetries: settings.maxRetries ?? 2
        })
      : new UnselectedProviderGateway();
  }
}

/** The workspace's knowledge index, unless project knowledge is switched off. */
function openBootKnowledgeIndex(
  ctx: GuiRuntimeContext
): GuiRuntimeContext["projectKnowledgeIndex"] {
  // The knowledge index is surface-agnostic. Building it for chat only
  // would leave `search_project_knowledge` advertised but structurally dead in
  // code mode — the surface where "where is X implemented" matters most. The
  // index itself is per-symbol over workspace source (`resolveKnowledgeSources`
  // appends `{ path: workspaceRoot, kind: "code" }` without asking the mode), so
  // nothing about it is chat-specific.
  //
  // Constructing it is cheap — it opens SQLite and returns. Population happens
  // in the background after boot and incrementally from there (mtime/hash, so
  // unchanged files cost nothing), never on the boot path.
  return ctx.settings.projectKnowledgeEnabled !== false
    ? openKnowledgeIndex({
        workspaceRoot: ctx.workspaceRoot,
        documentCacheDir: knowledgeDocumentCacheDir(ctx.configDir),
        ...buildProjectKnowledgeConfig(ctx.settings, { perSearchReranker: ctx.isChatMode })
      })
    : undefined;
}

/**
 * Populates `ctx.settings`, `ctx.persistProjectSettings`,
 * `ctx.persistProjectSettingsOrThrow`, `ctx.syncNpmIgnoreScriptsEnv`,
 * `ctx.activeGateway`, `ctx.gateway`, `ctx.roleGateways`,
 * `ctx.modelDiscovery`, and `ctx.projectKnowledgeIndex`.
 */
export async function bootstrapProviderAndSettings(ctx: GuiRuntimeContext): Promise<void> {
  loadBootSettings(ctx);
  wireSettingsPersistence(ctx);

  ctx.syncNpmIgnoreScriptsEnv = (current: AppSettings): void => {
    if (current.npmIgnoreScripts) {
      process.env.MOKUN_NPM_IGNORE_SCRIPTS = "1";
    } else {
      delete process.env.MOKUN_NPM_IGNORE_SCRIPTS;
    }
  };
  ctx.syncNpmIgnoreScriptsEnv(ctx.settings);
  declareEnabledModelOverrides(ctx.settings);

  ctx.activeGateway = initialGateway(ctx.settings);

  // The settings (default) provider's gateway, hot-swappable. A session's
  // own `main` gateway follows its pick (`mainGatewayOf`), not this handle.
  ctx.gateway = forwardingGateway(() => ctx.activeGateway);

  ctx.roleGateways = new RoleGatewayRegistry(
    () => ctx.settings,
    () => ctx.activeGateway
  );

  ctx.modelDiscovery = new ModelDiscoveryService({
    resolveGateway: (provider) => ctx.roleGateways.gatewayForProvider(provider),
    defaultProvider: () => defaultProviderId(ctx.settings),
    cachePath: path.join(ctx.configDir, "provider-model-catalog.json")
  });
  ctx.projectKnowledgeIndex = openBootKnowledgeIndex(ctx);

  // Sync the shared model-selection store from the app-wide provider settings
  // so every workspace/mode process uses the same default + role models.
  if (ctx.settings.defaultModel) {
    await ctx.selectionStore.setDefaultModel(ctx.settings.defaultModel);
  }
}
