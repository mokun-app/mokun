// ── One-time move of the switches to the app ────────────────────────────────
// Skills and connectors are app-global: `mcpEnabled` and `skillsEnabled`
// have one app value (`global-project-defaults.ts`) and a
// project stores one only to deviate. Before that, the process root's own file
// held them. The shared space (chat runtime) was the Settings pages' project:
// what it stored becomes the app's value, and it follows the app from then on.
// A code workspace keeps a stored value only where it differs from the default
// (a stored default was never a decision); that is its override from then on.
// Each root is migrated once (`MARKER_FILE`).
import { readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import {
  GLOBAL_PROJECT_DEFAULT_KEYS,
  clearProjectScopedSettingsOrThrow,
  defaultSettings,
  loadGlobalProjectDefaults,
  readLegacySwitches,
  noteSuppressedError,
  updateGlobalProjectDefaults,
  workspaceTrustKey,
  updateFileAtomic,
  type AppSettings
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const MARKER_FILE = "app-switches-migration.json";

interface MigrationMarker {
  /** Workspace trust key → the root's switches were migrated. */
  roots?: Record<string, true>;
}

type MigrationHost = Pick<GuiRuntimeContext, "configDir" | "workspaceRoot" | "isChatMode">;

export function readMarker(configDir: string): MigrationMarker {
  try {
    return JSON.parse(readFileSync(path.join(configDir, MARKER_FILE), "utf8")) as MigrationMarker;
  } catch (error) {
    noteSuppressedError("app-switches-migration.readMarker", error, "probe");
    return {};
  }
}

export function markMigrated(configDir: string, key: string): void {
  updateFileAtomic(path.join(configDir, MARKER_FILE), (current) => {
    const marker = current ? (JSON.parse(current) as MigrationMarker) : {};
    return JSON.stringify({ ...marker, roots: { ...marker.roots, [key]: true } }, null, 2);
  });
}

function deviating(stored: Partial<AppSettings>): Partial<AppSettings> {
  const defaults: Record<string, unknown> = { ...defaultSettings };
  const picked: Record<string, unknown> = {};
  for (const key of GLOBAL_PROJECT_DEFAULT_KEYS) {
    const value = (stored as Record<string, unknown>)[key];
    if (value !== undefined && !isDeepStrictEqual(value, defaults[key])) picked[key] = value;
  }
  return picked as Partial<AppSettings>;
}

/**
 * Migrate the switches of the process root once, from what its file held and
 * the old load honoured (`readLegacySwitches`): the shared space seeds the app's
 * value (only for a key the app does not store yet) and follows it; a code
 * workspace drops the stored values that equal the default and keeps the rest
 * as its override. A value the old load would not have honoured (no seal, or
 * the seal store unreadable) is neither used nor deleted, and keeps the root
 * unmarked, so a later start can still migrate it once it is sealed.
 */
export function migrateAppSwitches(ctx: MigrationHost): void {
  const key = workspaceTrustKey(ctx.workspaceRoot);
  if (readMarker(ctx.configDir).roots?.[key]) return;
  try {
    const { honoured, unverified } = readLegacySwitches(ctx.workspaceRoot, ctx.configDir);
    const names = Object.keys(honoured) as (keyof AppSettings)[];
    if (ctx.isChatMode) {
      const known = loadGlobalProjectDefaults(ctx.configDir) as Record<string, unknown>;
      const seed = Object.fromEntries(
        Object.entries(deviating(honoured)).filter(([name]) => known[name] === undefined)
      ) as Partial<AppSettings>;
      if (Object.keys(seed).length > 0) updateGlobalProjectDefaults(ctx.configDir, seed);
      if (names.length > 0)
        clearProjectScopedSettingsOrThrow(ctx.workspaceRoot, names, ctx.configDir);
    } else {
      const kept = deviating(honoured) as Record<string, unknown>;
      const dropped = names.filter((name) => !(name in kept));
      if (dropped.length > 0)
        clearProjectScopedSettingsOrThrow(ctx.workspaceRoot, dropped, ctx.configDir);
    }
    if (unverified.length > 0) {
      noteSuppressedError(
        "app-switches-migration",
        new Error(`left ${unverified.join(", ")} in place: no Mokun seal`),
        "probe"
      );
      return;
    }
    markMigrated(ctx.configDir, key);
  } catch (error) {
    // Unmarked: the next start tries again; until then the root's own file still answers.
    noteSuppressedError("app-switches-migration", error);
  }
}
