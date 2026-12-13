// ── Settings load + provider gateway bootstrap ──────────────────────────────
// Loads persisted settings (merging the app-wide provider slice + per-workspace
// overrides), builds the hot-swappable provider gateway, and syncs the shared
// model-selection store. Must run after `ctx.selectionStore` is constructed.
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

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
  loadStoredProjectScopedSettings,
  projectSettingsStamp,
  GLOBAL_PROJECT_DEFAULT_KEYS,
  PROJECT_SCOPED_SETTING_KEYS,
  resolveGlobalProjectDefaults,
  clearProjectScopedSettingsOrThrow,
  saveProjectScopedSettingsOrThrow,
  roleOverridesFromSettings,
  mergeAllowedCommands,
  resolveSettingsWithGlobalProvider,
  saveProjectSettings,
  saveProjectSettingsOrThrow,
  seedProjectFromGlobal,
  stripGlobalProviderSettings,
  type AppSettings
} from "@mokun/runtime";

import {
  buildProjectKnowledgeConfig,
  knowledgeDocumentCacheDir
} from "./project-knowledge-config.js";
import { migrateSharedSpace } from "./shared-space-migration.js";
import { migrateAppSwitches } from "./app-switches-migration.js";
import { managedChatProjectRoot } from "./chat-project-index.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/**
 * Populates `ctx.settings`, `ctx.persistProjectSettings`,
 * `ctx.persistProjectSettingsOrThrow`, `ctx.syncNpmIgnoreScriptsEnv`,
 * `ctx.activeGateway`, `ctx.gateway`, `ctx.roleGateways`,
 * `ctx.modelDiscovery`, and `ctx.projectKnowledgeIndex`.
 */
export async function bootstrapProviderAndSettings(ctx: GuiRuntimeContext): Promise<void> {
  // ── Settings (with skills migration) ─────────────────────────────────
  // The Settings window's slice (provider, models, app preferences) is
  // app-wide in Application Support; what Customize shows stays per workspace
  // in .mokun/settings.json. The shell allowlist is app-wide in its own file.
  migrateAppSwitches(ctx);
  migrateSharedSpace(ctx);
  const projectFile = seedProjectFromGlobal(
    ctx.configDir,
    loadProjectSettings(ctx.workspaceRoot, ctx.configDir)
  );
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

  ctx.syncNpmIgnoreScriptsEnv = (current: AppSettings): void => {
    if (current.npmIgnoreScripts) {
      process.env.MOKUN_NPM_IGNORE_SCRIPTS = "1";
    } else {
      delete process.env.MOKUN_NPM_IGNORE_SCRIPTS;
    }
  };
  ctx.syncNpmIgnoreScriptsEnv(ctx.settings);
  declareEnabledModelOverrides(ctx.settings);

  // ── Provider gateway (hot-swappable) ─────────────────────────────────────
  // Build the initial gateway from persisted settings before model discovery or
  // generation can run. Swift later re-sends Keychain-backed API keys, but the
  // selected provider/base URL must be correct from process start.
  try {
    ctx.activeGateway = createGateway(ctx.settings);
  } catch (err) {
    console.error("[gui-server] initial provider setup failed, falling back to defaults:", err);
    const envBaseUrl = process.env.MOKUN_BASE_URL;
    ctx.activeGateway = envBaseUrl
      ? new OpenAICompatibleGateway({
          baseUrl: envBaseUrl,
          apiKey: process.env.MOKUN_API_KEY ?? "lm-studio",
          requestTimeoutMs: Number(
            process.env.MOKUN_REQUEST_TIMEOUT_MS ?? defaultSettings.requestTimeoutMs
          ),
          maxRetries: ctx.settings.maxRetries ?? 2
        })
      : new UnselectedProviderGateway();
  }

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
  ctx.projectKnowledgeIndex =
    ctx.settings.projectKnowledgeEnabled !== false
      ? openKnowledgeIndex({
          workspaceRoot: ctx.workspaceRoot,
          documentCacheDir: knowledgeDocumentCacheDir(ctx.configDir),
          ...buildProjectKnowledgeConfig(ctx.settings, { perSearchReranker: ctx.isChatMode })
        })
      : undefined;

  // Sync the shared model-selection store from the app-wide provider settings
  // so every workspace/mode process uses the same default + role models.
  if (ctx.settings.defaultModel) {
    await ctx.selectionStore.setDefaultModel(ctx.settings.defaultModel);
  }

  // Vision / sub-agent model overrides from settings (the main model has none:
  // the composer pick is its only owner).
  await ctx.selectionStore.setRoleOverrides(roleOverridesFromSettings(ctx.settings));
}

// ── Per-project settings ────────────────────────────────────────────────────
// A chat runtime serves chats of several projects, but `ctx.settings` is the
// process root's. The project-scoped keys (`PROJECT_SCOPED_SETTING_KEYS`) are
// each project's own: stored in its `.mokun/settings.json`, inherited from
// `ctx.settings` until the project stores one. The switches the app holds a
// value for (`GLOBAL_PROJECT_DEFAULT_KEYS`) resolve the same way for every
// project, the process root (the shared space, a code workspace) included:
// stored override, else the app's value in `ctx.settings`, else the default.

export type ProjectSettingsHost = Pick<
  GuiRuntimeContext,
  "settings" | "isChatMode" | "workspaceRoot" | "configDir"
>;

interface ProjectSettingsEntry {
  stamp: string;
  base: AppSettings;
  value: AppSettings;
}

const projectSettingsCache = new WeakMap<object, Map<string, ProjectSettingsEntry>>();

/** `root` as a chat project other than the process root (the folder its own settings live in), else undefined. */
export function projectSettingsRoot(
  ctx: ProjectSettingsHost,
  root: string | undefined
): string | undefined {
  if (!ctx.isChatMode) return undefined;
  const project = managedChatProjectRoot(ctx.configDir, root);
  return project && project !== path.resolve(ctx.workspaceRoot) ? project : undefined;
}

/**
 * The folder whose own `.mokun/settings.json` can hold an override of the
 * app's switches for `root`: a chat project, or the process root when named
 * (the shared space, the code workspace).
 */
export function switchOverrideRoot(
  ctx: ProjectSettingsHost,
  root: string | undefined
): string | undefined {
  if (typeof root !== "string" || root.length === 0) return undefined;
  const project = projectSettingsRoot(ctx, root);
  if (project) return project;
  const processRoot = path.resolve(ctx.workspaceRoot);
  return path.resolve(root) === processRoot ? processRoot : undefined;
}

/**
 * The effective settings of the project at `root`: the process value (the
 * app's, for the switches) under the project's own stored overrides. No root
 * is the process value itself.
 */
export function projectSettingsFor(
  ctx: ProjectSettingsHost,
  root: string | undefined
): AppSettings {
  const target = switchOverrideRoot(ctx, root);
  if (!target) return ctx.settings;
  let entries = projectSettingsCache.get(ctx);
  if (!entries) {
    entries = new Map<string, ProjectSettingsEntry>();
    projectSettingsCache.set(ctx, entries);
  }
  const stamp = projectSettingsStamp(target);
  const hit = entries.get(target);
  if (hit && hit.stamp === stamp && hit.base === ctx.settings) return hit.value;
  const stored = loadStoredProjectScopedSettings(target, ctx.configDir);
  // The process root's other keys already are `ctx.settings`; only its switches are its own.
  const managed = projectSettingsRoot(ctx, root) !== undefined;
  const own = managed ? stored : pickSwitches(stored);
  const value: AppSettings =
    managed || Object.keys(own).length > 0 ? { ...ctx.settings, ...own } : ctx.settings;
  entries.set(target, { stamp, base: ctx.settings, value });
  return value;
}

/** The app-held switches of `settings`. */
function pickSwitches(settings: Partial<AppSettings>): Partial<AppSettings> {
  const source = settings as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  return picked as Partial<AppSettings>;
}

/** The switches the project at `root` stores itself: those it overrides, the rest follow the app. */
export function projectSwitchOverrides(
  ctx: ProjectSettingsHost,
  root: string | undefined
): Partial<AppSettings> {
  const target = switchOverrideRoot(ctx, root);
  return target ? pickSwitches(loadStoredProjectScopedSettings(target, ctx.configDir)) : {};
}

/** The project-scoped keys of `settings`. */
export function pickProjectScopedSettings(settings: Partial<AppSettings>): Partial<AppSettings> {
  const source = settings as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of PROJECT_SCOPED_SETTING_KEYS) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  return picked as Partial<AppSettings>;
}

/** The project-scoped keys of `next` that differ from what the project at `root` has now. */
export function changedProjectScopedSettings(
  ctx: ProjectSettingsHost,
  root: string | undefined,
  next: Partial<AppSettings>
): Partial<AppSettings> {
  const current: Record<string, unknown> = { ...projectSettingsFor(ctx, root) };
  const picked = pickProjectScopedSettings(next) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(picked).filter(([key, value]) => !isDeepStrictEqual(value, current[key]))
  ) as Partial<AppSettings>;
}

/** Save the project-scoped keys of `patch` into the own settings file of the project folder `project`. */
export function persistProjectSettingsFor(
  ctx: ProjectSettingsHost,
  project: string,
  patch: Partial<AppSettings>
): void {
  saveProjectScopedSettingsOrThrow(project, pickProjectScopedSettings(patch), ctx.configDir);
  projectSettingsCache.get(ctx)?.delete(project);
}

/** Drop the project's override of `keys`: it follows what it would inherit again. */
export function clearProjectSettingsFor(
  ctx: ProjectSettingsHost,
  project: string,
  keys: readonly (keyof AppSettings)[]
): void {
  clearProjectScopedSettingsOrThrow(project, keys, ctx.configDir);
  projectSettingsCache.get(ctx)?.delete(project);
}
