// The project's hook files as loaded and their consent.
import {
  pinnedHookScripts,
  resolveProjectHooksTrust,
  type ProjectHooksTrustStatus
} from "../../hooks/project-hooks-trust.js";
import { loadImportedClaudeHooks, loadTrustedLayerHooks, mergeHookConfigs } from "./hook-layers.js";
import { judgeImportedHooks, type JudgedHookPart } from "./imported-hooks-consent.js";
import { readHookSwitches, withoutSwitchedOff } from "./hook-switches.js";
import {
  getProjectHooksPath,
  layerPaths,
  loadProjectHooks,
  PROJECT_HOOKS_SOURCE,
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
  /** The user switched every hook of this project off; only managed ones run. */
  allOff: boolean;
  /** Managed + user files (outside every workspace): run without a consent record. */
  layers: MokunProjectHooksConfig[];
  /** Imported Claude hooks of the sources the user approved. */
  imported: MokunProjectHooksConfig;
  /** Imported sources that wait for the user's approval. */
  importedOff: JudgedHookPart[];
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
  const switches = readHookSwitches(options.configDir, workspaceRoot);
  const judged = judgeImportedHooks(options.configDir, workspaceRoot, imported);
  const importedOff = judged.filter(({ state }) => state !== "trusted");
  if (importedOff.length > 0) {
    console.warn(
      `[hooks] hooks imported from ${importedOff.map(({ part }) => part.id).join(", ")} stay off until the user approves them in Project Hooks settings`
    );
  }
  const config = runnable
    ? withoutSwitchedOff(onDisk, PROJECT_HOOKS_SOURCE, switches)
    : WITHHELD_CONFIG;
  const approved = mergeHookConfigs(
    judged
      .filter(({ state }) => state === "trusted")
      .map(({ part }) => withoutSwitchedOff(part.config, part.id, switches))
  );
  return {
    config,
    trust,
    allOff: switches.allOff,
    layers: loadTrustedLayerHooks(paths).map(({ id, config: layer }) =>
      id === "managed" ? layer : withoutSwitchedOff(layer, id, switches)
    ),
    imported: approved,
    importedOff,
    pinnedScripts: {
      ...pinnedHookScripts(config, workspaceRoot),
      ...pinnedHookScripts(approved, workspaceRoot)
    },
    reportedProblems: new Set()
  };
}
