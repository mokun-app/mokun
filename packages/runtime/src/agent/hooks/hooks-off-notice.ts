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
import { loadProjectHooks, type MokunProjectHooksConfig } from "./hook-config.js";
import { mergeHookConfigs } from "./hook-layers.js";
import type { LoadedProjectHooks } from "./hook-load.js";

/** Which version of a project's switched-off hooks the user was told about. */
const TOLD_STORE = "hooks-off-told.json";

const isOff = (state: LoadedProjectHooks["trust"]["state"]): boolean =>
  state === "untrusted" || state === "changed";

/** How many hooks are off, the first time this version of them is met; otherwise undefined. */
export function takeHooksOffNotice(
  workspaceRoot: string,
  options: { configDir: string },
  loaded: LoadedProjectHooks
): number | undefined {
  // Nobody has to be told about hooks they switched off themselves.
  if (loaded.allOff) return undefined;
  const off: MokunProjectHooksConfig[] = [];
  if (isOff(loaded.trust.state)) off.push(loadProjectHooks(workspaceRoot));
  // Hooks of the user's own Claude setup are no surprise; the project's are, and approved ones that went off.
  for (const { part, state } of loaded.importedOff) {
    if (part.fromProject || state === "changed") off.push(part.config);
  }
  const merged = mergeHookConfigs(off);
  if (!projectHooksNeedConsent(merged)) return undefined;
  const { configDir } = options;
  if (resolveProjectHooksTrust(configDir, workspaceRoot, merged, TOLD_STORE).state === "trusted") {
    return undefined;
  }
  recordProjectHooksTrust(configDir, workspaceRoot, merged, TOLD_STORE);
  return configHookCommands(merged).length;
}
