import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { normalizeHooksConfig } from "../../hooks/hooks-config-normalize.js";
import type { HookLayerPaths } from "./hook-layers.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type {
  HookTrustScope,
  MokunCommandHook,
  MokunHookGroupsByEvent,
  MokunHookMatcherGroup,
  MokunProjectHooksConfig,
  SkillHookGroupsOptions,
  SkillHookSource,
  SkillHookTrustTag
} from "../../hooks/hook-config-types.js";

export type {
  HookTrustScope,
  MokunCommandHook,
  MokunHookGroupsByEvent,
  MokunHookMatcherGroup,
  MokunProjectHooksConfig,
  SkillHookGroupsOptions,
  SkillHookSource,
  SkillHookTrustTag
};

export const DEFAULT_PROJECT_HOOKS_JSON = JSON.stringify(
  {
    enabled: true,
    hooks: {
      PreToolUse: [
        {
          matcher: "shell_exec|shell_start",
          hooks: [
            {
              type: "command",
              failClosed: true,
              command:
                "node -e \"let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{const i=JSON.parse(s);const a=JSON.parse(i.tool_input_raw||'{}');if(/rm\\\\s+-rf/.test(a.command||'')){console.error('Blocked destructive rm -rf command');process.exit(2)}})\""
            }
          ]
        }
      ]
    }
  },
  null,
  2
);

const MOKUN_DIR = ".mokun";
const HOOKS_FILE = "hooks.json";
/** The source id of the project's own file. */
export const PROJECT_HOOKS_SOURCE = "project";
/** Workspace-relative location of the project hooks config. */
export const PROJECT_HOOKS_RELATIVE_PATH = `${MOKUN_DIR}/${HOOKS_FILE}`;

export function getProjectHooksPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, MOKUN_DIR, HOOKS_FILE);
}

export function loadProjectHooks(workspaceRoot: string): MokunProjectHooksConfig {
  const filePath = getProjectHooksPath(workspaceRoot);
  if (!existsSync(filePath)) return { enabled: false, hooks: {} };
  try {
    return normalizeHooksConfig(JSON.parse(readFileSync(filePath, "utf-8")));
  } catch (error) {
    const loadError = `${PROJECT_HOOKS_RELATIVE_PATH} could not be read (${unknownErrorMessage(error)}); its hooks are off`;
    console.warn(`[hooks] ${loadError}`);
    return { enabled: false, hooks: {}, loadError };
  }
}

export function readProjectHooksJson(workspaceRoot: string): string {
  const filePath = getProjectHooksPath(workspaceRoot);
  if (!existsSync(filePath)) return DEFAULT_PROJECT_HOOKS_JSON;
  return readFileSync(filePath, "utf-8");
}

export function saveProjectHooksJson(workspaceRoot: string, json: string): MokunProjectHooksConfig {
  const parsed = normalizeHooksConfig(JSON.parse(json));
  writeFileAtomic(getProjectHooksPath(workspaceRoot), JSON.stringify(parsed, null, 2));
  return parsed;
}

/** Where the non-project hook files live; tests point these at temp dirs. */
export type HookLayerOverrides = Pick<HookLayerPaths, "managedPath" | "homeDir">;

export function layerPaths(
  configDir: string,
  workspaceRoot: string,
  overrides?: HookLayerOverrides
): HookLayerPaths {
  return { configDir, workspaceRoot, ...overrides };
}

/** What a runner enforces while the user has not approved the file: nothing. */
export const WITHHELD_CONFIG: MokunProjectHooksConfig = { enabled: false, hooks: {} };
