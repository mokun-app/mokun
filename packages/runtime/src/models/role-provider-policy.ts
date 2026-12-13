/**
 * Per-role provider + model resolution.
 *
 * `main` is the composer pick of the SESSION ({@link MainModelPick}); the
 * settings `provider` + `defaultModel` only seed new sessions and stand in for
 * sessions persisted before they carried a pick; the main pick also reads
 * every image. `subagent` may override both, so a remote sub-agent can run
 * beside a local main model (or any other mix). Empty provider/model means
 * "inherit the main pick".
 */

import type { AppSettings } from "../agent/theme.js";
import type { ModelRole, ModelRoleOverrides } from "./types.js";

const ROLE_MODEL_KEYS = {
  main: "defaultModel",
  subagent: "subAgentModel"
} as const satisfies Record<ModelRole, keyof AppSettings>;

const ROLE_PROVIDER_KEYS = {
  main: "provider",
  subagent: "subAgentProvider"
} as const satisfies Record<ModelRole, keyof AppSettings>;

/** The `main` role of one session: the provider + model its composer picked. */
export interface MainModelPick {
  provider: string;
  model: string;
}

/**
 * Settings provider id — the app default every new session starts from. Empty
 * when the user has not chosen one: no provider is implied, so nothing is
 * contacted until a choice is made.
 */
export function defaultProviderId(settings: AppSettings): string {
  return String(settings.provider ?? "").trim();
}

/** True once the user (or an earlier setup) chose the app's provider. */
export function hasSelectedProvider(settings: Pick<AppSettings, "provider">): boolean {
  return String(settings.provider ?? "").trim().length > 0;
}

/** The pick a new session starts with (and the fallback for a pick-less one). */
export function defaultMainModelPick(settings: AppSettings, fallbackModel = ""): MainModelPick {
  return {
    provider: defaultProviderId(settings),
    model: String(settings.defaultModel ?? "").trim() || fallbackModel
  };
}

/**
 * The pick a persisted session resumes with. Only a COMPLETE pick (provider +
 * model) is restored: a bare model id from before sessions carried their
 * provider names nothing on today's default provider, so it falls back.
 */
export function resolveSessionMainModelPick(
  session: { activeModel?: string | null; activeProvider?: string | null } | null | undefined,
  settings: AppSettings,
  fallbackModel = ""
): MainModelPick {
  const provider = String(session?.activeProvider ?? "").trim();
  const model = String(session?.activeModel ?? "").trim();
  if (provider && model) return { provider, model };
  return defaultMainModelPick(settings, fallbackModel);
}

/**
 * The pick to keep when a peer process rewrote this session's file. Only a
 * COMPLETE peer pick replaces ours: an older peer writes the file without
 * `activeProvider`, and falling back to the app default there would silently
 * retarget a chat whose pick we know.
 */
export function adoptPeerMainModelPick(
  current: MainModelPick,
  peer: { activeModel?: string | null; activeProvider?: string | null } | null | undefined
): MainModelPick {
  const provider = String(peer?.activeProvider ?? "").trim();
  const model = String(peer?.activeModel ?? "").trim();
  return provider && model ? { provider, model } : current;
}

/**
 * Effective provider id for a role. `main` runs the session pick when one is
 * given. A role without its own model runs the main model, so it runs on the
 * main pick's provider (a role provider alone means nothing). A role WITH its
 * own model is an app setting: it runs on its provider override, else on the
 * settings provider — never on whatever provider the chat picked, which would
 * send e.g. a local sub-agent model id to a hosted API.
 */
export function resolveProviderForRole(
  settings: AppSettings,
  role: ModelRole,
  mainPick?: Pick<MainModelPick, "provider"> | null
): string {
  const mainProvider = mainPick?.provider.trim() || defaultProviderId(settings);
  if (role === "main" || !resolveRoleModelOverride(settings, role)) return mainProvider;
  return String(settings[ROLE_PROVIDER_KEYS[role]] ?? "").trim() || defaultProviderId(settings);
}

/** Role model id from settings, or undefined when inheriting defaultModel. */
export function resolveRoleModelOverride(
  settings: AppSettings,
  role: ModelRole
): string | undefined {
  const value = String(settings[ROLE_MODEL_KEYS[role]] ?? "").trim();
  return value || undefined;
}

/**
 * The settings-owned overrides the model-selection store serves. `main` never
 * has one: the composer pick (`defaultModel`) is its only owner.
 */
export function roleOverridesFromSettings(settings: AppSettings): ModelRoleOverrides {
  return {
    subagent: resolveRoleModelOverride(settings, "subagent") ?? null
  };
}
