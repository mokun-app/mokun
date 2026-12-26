// The project's hook files as loaded and their consent.
import {
  IMPORTED_HOOKS_TRUST_STORE,
  pinnedHookScripts,
  resolveProjectHooksTrust,
  type ProjectHooksTrustStatus
} from "../../hooks/project-hooks-trust.js";
import { loadImportedClaudeHooks, loadTrustedLayerHooks } from "./hook-layers.js";
import {
  getProjectHooksPath,
  layerPaths,
  loadProjectHooks,
  WITHHELD_CONFIG,
  type MokunProjectHooksConfig,
  type HookLayerOverrides
} from "./hook-config.js";

export interface ProjectHookRunnerOptions extends HookLayerOverrides {
  /** Mokun's global config dir — where the user's hooks consent lives. */
  configDir: string;
}

/** Every hook file as loaded and its consent — shared by every session view. */
export interface LoadedProjectHooks {
  config: MokunProjectHooksConfig;
  trust: ProjectHooksTrustStatus;
  /** Managed + user files (outside every workspace): run without a consent record. */
  layers: MokunProjectHooksConfig[];
  /** Imported Claude hooks — run only when `importedTrust` is `trusted`. */
  imported: MokunProjectHooksConfig;
  importedTrust: ProjectHooksTrustStatus;
  /** Script digests the consented project / imported hooks run (re-checked per run). */
  pinnedScripts: Record<string, string>;
  /** Problems already shown to the model for this load; a reload shows them again. */
  reportedProblems: Set<string>;
}

/**
 * The file on disk only runs when the user approved exactly this content
 * (`project-hooks-trust.ts`); otherwise the runner enforces no project
 * hooks. Skill hooks have their own per-package consent (`SkillHookSource`).
 */
export function loadHookSet(
  workspaceRoot: string,
  options: ProjectHookRunnerOptions
): LoadedProjectHooks {
  const onDisk = loadProjectHooks(workspaceRoot);
  const trust = resolveProjectHooksTrust(options.configDir, workspaceRoot, onDisk);
  const runnable = trust.state === "trusted" || trust.state === "inactive";
  if (!runnable) {
    console.warn(
      `[hooks] ${getProjectHooksPath(workspaceRoot)} is ${trust.state === "changed" ? "changed since the user approved it" : "not approved by the user"}; ` +
        "project hooks stay off until it is saved from Mokun's Project Hooks settings"
    );
  }
  const paths = layerPaths(options.configDir, workspaceRoot, options);
  const imported = loadImportedClaudeHooks(paths);
  const importedTrust = resolveProjectHooksTrust(
    options.configDir,
    workspaceRoot,
    imported.config,
    IMPORTED_HOOKS_TRUST_STORE
  );
  if (importedTrust.state === "untrusted" || importedTrust.state === "changed") {
    console.warn(
      `[hooks] hooks imported from ${imported.sources.join(", ")} stay off until the user approves them in Project Hooks settings`
    );
  }
  const config = runnable ? onDisk : WITHHELD_CONFIG;
  const importedConfig = importedTrust.state === "trusted" ? imported.config : WITHHELD_CONFIG;
  return {
    config,
    trust,
    layers: loadTrustedLayerHooks(paths),
    imported: importedConfig,
    importedTrust,
    pinnedScripts: {
      ...pinnedHookScripts(config, workspaceRoot),
      ...pinnedHookScripts(importedConfig, workspaceRoot)
    },
    reportedProblems: new Set()
  };
}
