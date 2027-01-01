/**
 * What the open project brings along for Mokun: hooks that wait for the
 * user's decision, and how much there is that starts nothing by itself. Shown
 * beside the project's waiting connectors when a folder is opened.
 */

import { loadPermissionSettings } from "../permissions/permission-settings.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { loadCommandFiles } from "./command-files.js";
import { waitingProjectHooks, type HookSourceView } from "./hooks/hook-sources.js";
import type { HookLayerOverrides } from "./hooks/hook-config.js";
import { loadSubAgentDefinitions } from "./sub-agent/agent-definitions.js";

export interface ProjectExtras {
  /** Sources with at least one hook to decide on. */
  hooks: HookSourceView[];
  /** Files of the project itself, never the user's own or a plugin's. */
  found: { agents: number; commands: number; skills: number; denyRules: number };
}

export const NO_PROJECT_EXTRAS: ProjectExtras = {
  hooks: [],
  found: { agents: 0, commands: 0, skills: 0, denyRules: 0 }
};

export function describeProjectExtras(
  input: { configDir: string; workspaceRoot: string; skills: number },
  overrides?: HookLayerOverrides
): ProjectExtras {
  const { configDir, workspaceRoot, skills } = input;
  const paths = { configDir, workspaceRoot, ...overrides };
  const own = (files: ReadonlyArray<{ path: string }>) =>
    files.filter((file) => isPathInsideRoot(workspaceRoot, file.path)).length;
  return {
    hooks: waitingProjectHooks(configDir, workspaceRoot, overrides),
    found: {
      agents: own(loadSubAgentDefinitions(paths)),
      commands: own(loadCommandFiles(paths)),
      skills,
      denyRules: loadPermissionSettings(paths).rules.filter(
        (rule) => rule.shared && rule.decision === "deny" && !rule.failClosed
      ).length
    }
  };
}
