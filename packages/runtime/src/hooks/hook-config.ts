import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { normalizeHooksConfig, type MokunHookEvent } from "./hooks-config-normalize.js";
import {
  IMPORTED_HOOKS_TRUST_STORE,
  recordProjectHooksTrust,
  resolveProjectHooksTrust,
  type ProjectHooksTrustStatus
} from "./project-hooks-trust.js";
import { loadImportedClaudeHooks, type HookLayerPaths } from "./hook-layers.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface MokunCommandHook {
  type: "command";
  command: string;
  timeoutMs?: number;
  /**
   * PreToolUse only: when the hook does not complete (timeout, crash, cut-off
   * output) the call is blocked instead of going ahead unchecked. For hooks
   * that are a security control.
   */
  failClosed?: boolean;
  /**
   * Extra environment for the command. Set only on skill groups (the skill's
   * snapshot root); never read from `.mokun/hooks.json`.
   */
  env?: Record<string, string>;
}

export interface MokunHookMatcherGroup {
  matcher?: string;
  hooks: MokunCommandHook[];
  /**
   * Set on groups contributed by a skill's `hooks:` block. The runner re-checks
   * it through `SkillHookSource.verify` (the user-level skill-hook consent
   * store), so an untagged or unapproved skill group never runs. Never read
   * from `.mokun/hooks.json`.
   */
  skillTrust?: SkillHookTrustTag;
}

export interface SkillHookTrustTag {
  skillId: string;
  /** Trust hash of the approved skill package version (its snapshot) the group runs from. */
  trustHash: string;
}

export interface MokunProjectHooksConfig {
  enabled?: boolean;
  hooks?: Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>>;
  /** Set when the file exists but could not be read; the hooks in it are off. */
  loadError?: string;
}

/** Hook groups contributed at run time (active project skills' `hooks:`). */
export type MokunHookGroupsByEvent = Partial<Record<MokunHookEvent, MokunHookMatcherGroup[]>>;

/** Where a runner's skill-hook consent is checked: its workspace + Mokun's config dir. */
export interface HookTrustScope {
  workspaceRoot: string;
  configDir: string;
}

/**
 * Skill hooks for the runner (`skills/skill-hook-consent.ts`). Independent of
 * the project hooks file and its consent — the user approves each skill
 * package's hooks separately, in Mokun's own config dir.
 */
export interface SkillHookGroupsOptions {
  /** A skill was just activated: re-check the live packages (and ask) before answering. */
  recheck?: boolean;
}

export interface SkillHookSource {
  /** Groups of active, user-approved skills; may ask the user first. */
  groups(scope: HookTrustScope, options?: SkillHookGroupsOptions): Promise<MokunHookGroupsByEvent>;
  /** Re-check one group's tag against the user's consent store and its snapshot. */
  verify(tag: SkillHookTrustTag, scope: HookTrustScope): boolean;
}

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

/** What the Project Hooks settings show: the file, and whether the user approved it. */
export interface ProjectHooksPayload {
  path: string;
  json: string;
  trust: ProjectHooksTrustStatus;
  /**
   * Hooks imported read-only from Claude settings files, translated to Mokun
   * tool names — shown so the user approves exactly what would run
   * (`trustImportedHooks`). Absent when no import file declares hooks.
   */
  imported?: { sources: string[]; json: string; trust: ProjectHooksTrustStatus };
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

export function describeProjectHooks(
  configDir: string,
  workspaceRoot: string,
  overrides?: HookLayerOverrides
): ProjectHooksPayload {
  const imported = loadImportedClaudeHooks(layerPaths(configDir, workspaceRoot, overrides));
  return {
    path: getProjectHooksPath(workspaceRoot),
    json: readProjectHooksJson(workspaceRoot),
    trust: resolveProjectHooksTrust(configDir, workspaceRoot, loadProjectHooks(workspaceRoot)),
    ...(imported.sources.length > 0
      ? {
          imported: {
            sources: imported.sources,
            json: JSON.stringify(imported.config, null, 2),
            trust: resolveProjectHooksTrust(
              configDir,
              workspaceRoot,
              imported.config,
              IMPORTED_HOOKS_TRUST_STORE
            )
          }
        }
      : {})
  };
}

/**
 * The user approved the imported Claude hooks they were shown. Consent is
 * recorded only when `hooksHash` still matches the files on disk — an edit
 * between showing and approving needs a fresh look.
 */
export function trustImportedHooks(
  configDir: string,
  workspaceRoot: string,
  hooksHash: string,
  overrides?: HookLayerOverrides
): ProjectHooksPayload {
  const imported = loadImportedClaudeHooks(layerPaths(configDir, workspaceRoot, overrides));
  const current = resolveProjectHooksTrust(
    configDir,
    workspaceRoot,
    imported.config,
    IMPORTED_HOOKS_TRUST_STORE
  );
  if (current.hooksHash !== hooksHash) {
    throw new Error("The imported hooks changed since they were shown — review them again.");
  }
  recordProjectHooksTrust(configDir, workspaceRoot, imported.config, IMPORTED_HOOKS_TRUST_STORE);
  return describeProjectHooks(configDir, workspaceRoot, overrides);
}

/**
 * The user saved this JSON from Mokun's Project Hooks settings: write it and
 * record consent to exactly that content (see `project-hooks-trust.ts`). The
 * only consent path — the model and repo checkouts only ever write the file.
 */
export function saveTrustedProjectHooksJson(
  configDir: string,
  workspaceRoot: string,
  json: string
): ProjectHooksPayload {
  const saved = saveProjectHooksJson(workspaceRoot, json);
  recordProjectHooksTrust(configDir, workspaceRoot, saved);
  return describeProjectHooks(configDir, workspaceRoot);
}

/** What a runner enforces while the user has not approved the file: nothing. */
export const WITHHELD_CONFIG: MokunProjectHooksConfig = { enabled: false, hooks: {} };
