/**
 * Says once that hooks a project brings do not run. Without it a team's check
 * is missing and nobody notices. Told per project and per version of the
 * hooks: the same switched-off hooks are never announced twice.
 */

import {
  projectHooksNeedConsent,
  recordProjectHooksTrust,
  resolveProjectHooksTrust
} from "../../hooks/project-hooks-trust.js";
import { configHookCommands } from "../../hooks/hook-script-refs.js";
import {
  layerPaths,
  loadProjectHooks,
  type HookLayerOverrides,
  type MokunProjectHooksConfig
} from "./hook-config.js";
import { loadImportedClaudeHooks } from "./hook-layers.js";
import type { LoadedProjectHooks } from "./hook-load.js";

/** Which version of a project's switched-off hooks the user was told about. */
const TOLD_STORE = "hooks-off-told.json";

const isOff = (state: LoadedProjectHooks["trust"]["state"]): boolean =>
  state === "untrusted" || state === "changed";

/** How many hooks are off, the first time this version of them is met; otherwise undefined. */
export function takeHooksOffNotice(
  workspaceRoot: string,
  options: HookLayerOverrides & { configDir: string },
  loaded: LoadedProjectHooks
): number | undefined {
  const off: MokunProjectHooksConfig[] = [];
  if (isOff(loaded.trust.state)) off.push(loadProjectHooks(workspaceRoot));
  if (isOff(loaded.importedTrust.state)) {
    const imported = loadImportedClaudeHooks(layerPaths(options.configDir, workspaceRoot, options));
    // Hooks of the user's own Claude setup are no surprise; the project's are, and approved ones that went off.
    if (imported.fromProject || loaded.importedTrust.state === "changed") off.push(imported.config);
  }
  const merged: MokunProjectHooksConfig = { enabled: true, hooks: {} };
  for (const config of off) {
    for (const [event, groups] of Object.entries(config.hooks ?? {})) {
      const key = event as keyof NonNullable<typeof config.hooks>;
      merged.hooks![key] = [...(merged.hooks![key] ?? []), ...(groups ?? [])];
    }
  }
  if (!projectHooksNeedConsent(merged)) return undefined;
  const { configDir } = options;
  if (resolveProjectHooksTrust(configDir, workspaceRoot, merged, TOLD_STORE).state === "trusted") {
    return undefined;
  }
  recordProjectHooksTrust(configDir, workspaceRoot, merged, TOLD_STORE);
  return configHookCommands(merged).length;
}
