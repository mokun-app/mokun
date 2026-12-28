import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import {
  GLOBAL_PROJECT_DEFAULT_KEYS,
  SANDBOX_DEFAULT_KEYS
} from "../settings/global-setting-keys.js";
import {
  PROJECT_SCOPED_SETTING_KEYS,
  clearProjectScopedSettingsOrThrow,
  loadStoredProjectScopedSettings,
  projectSettingsStamp,
  saveProjectScopedSettingsOrThrow
} from "../settings/settings-persistence.js";
import { managedChatProjectRoot } from "./chat-project-index.js";
import type { AppSettings } from "../settings/app-settings.js";

// ── Per-project settings ────────────────────────────────────────────────────
// A chat runtime serves chats of several projects, but the host's settings is the
// process root's. The project-scoped keys (`PROJECT_SCOPED_SETTING_KEYS`) are
// each project's own: stored in its `.mokun/settings.json`, inherited from
// the host's settings until the project stores one. The switches the app holds a
// value for (`GLOBAL_PROJECT_DEFAULT_KEYS`) resolve the same way for every
// project, the process root (the shared space, a code workspace) included:
// stored override, else the app's value in the host's settings, else the default.
// The sandbox is one per process, so in a chat runtime its keys are the app's alone.

export interface ProjectSettingsHost {
  settings: AppSettings;
  isChatMode: boolean;
  workspaceRoot: string;
  configDir: string;
}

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

/** What the project folder `project` stores and may decide in this runtime. */
export function storedProjectSettings(
  ctx: ProjectSettingsHost,
  project: string
): Partial<AppSettings> {
  const stored = loadStoredProjectScopedSettings(project, ctx.configDir);
  if (ctx.isChatMode) for (const key of SANDBOX_DEFAULT_KEYS) delete stored[key];
  return stored;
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
  const stored = storedProjectSettings(ctx, target);
  // The process root's other keys already are the host's settings; only its switches are its own.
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
  return picked;
}

/** The switches the project at `root` stores itself: those it overrides, the rest follow the app. */
export function projectSwitchOverrides(
  ctx: ProjectSettingsHost,
  root: string | undefined
): Partial<AppSettings> {
  const target = switchOverrideRoot(ctx, root);
  return target ? pickSwitches(storedProjectSettings(ctx, target)) : {};
}

/** The project-scoped keys of `settings`. */
export function pickProjectScopedSettings(settings: Partial<AppSettings>): Partial<AppSettings> {
  const source = settings as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of PROJECT_SCOPED_SETTING_KEYS) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  return picked;
}

/** The project-scoped keys of `next` that differ from what the project at `root` has now. */
export function changedProjectScopedSettings(
  ctx: ProjectSettingsHost,
  root: string | undefined,
  next: Partial<AppSettings>
): Partial<AppSettings> {
  const current: Record<string, unknown> = { ...projectSettingsFor(ctx, root) };
  const picked = pickProjectScopedSettings(next) as Record<string, unknown>;
  if (ctx.isChatMode) for (const key of SANDBOX_DEFAULT_KEYS) delete picked[key];
  return Object.fromEntries(
    Object.entries(picked).filter(([key, value]) => !isDeepStrictEqual(value, current[key]))
  );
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
