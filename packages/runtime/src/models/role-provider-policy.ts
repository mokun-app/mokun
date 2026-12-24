/**
 * Provider + model resolution.
 *
 * The composer pick of the SESSION ({@link MainModelPick}) is the only model
 * every role runs on; the settings `provider` + `defaultModel` only seed new
 * sessions and stand in for sessions persisted before they carried a pick.
 */

import type { AppSettings } from "../settings/app-settings.js";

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
 * Effective provider id of a session: its pick's provider, else the settings
 * provider.
 */
export function resolvePickProvider(
  settings: AppSettings,
  mainPick?: Pick<MainModelPick, "provider"> | null
): string {
  return mainPick?.provider.trim() || defaultProviderId(settings);
}
