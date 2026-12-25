/**
 * Skill system types — Agent Skills spec compatible.
 *
 * Skills are Markdown files with YAML frontmatter that extend the agent's
 * capabilities. They are discovered from configured directories and injected
 * into the system prompt at turn time.
 */

import { PROJECT_SKILL_REL_DIRS } from "../utils/skill-paths.js";
import type { SkillExecutionContext } from "./skill-execution-context.js";
import type { SkillHooksDeclaration } from "./skill-hooks.js";
import type { SkillDeniedOutput } from "./skill-output-policy.js";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

/** Where a skill was loaded from. */
export type SkillSource = "builtin" | "project" | "global" | "remote";

/** Priority level for skill injection order. */
export type SkillPriority = "low" | "normal" | "high" | "critical";

/**
 * A supporting file that lives in the same directory as SKILL.md.
 * Text files are embedded inline; binary files are listed by path only.
 */
export interface SkillAsset {
  /** Path relative to the skill's sourceDir (e.g. "tokens/colors.json"). */
  relativePath: string;
  /**
   * File content as UTF-8 text, or null when the file is binary / too large
   * (the path is still listed in the skill section so the model knows it exists).
   */
  content: string | null;
}

export type SkillToolDependencyType = "tool" | "mcp" | "connector";

export interface SkillToolDependency {
  type: SkillToolDependencyType;
  value: string;
  description?: string;
}

export interface SkillDependencies {
  tools: SkillToolDependency[];
  mcpServers: string[];
}

/** How supporting skill files are embedded into the system prompt. */
export type SkillInjectAssetsMode = "greedy" | "none" | "allowlist";

/** A single parsed skill. */
export interface Skill {
  /** Explicit frontmatter `id`, else the normalized directory name; `<plugin>:` for plugin skills. */
  id: string;
  /** Ids earlier Mokun versions derived — honoured for persisted enable/disable lists. */
  legacyIds?: string[] | undefined;
  name: string;
  description: string;
  content: string;
  slashCommand: string | undefined;
  mode: string | undefined;
  references: string[] | undefined;
  /** When set, the skill ships its own visual deliverable — Mokun artifact tools stay off. */
  ownsOutput?: boolean | string | undefined;
  /** Frontmatter `intermediate_files` globs — working copies kept out of reported files. */
  intermediateFiles?: string[] | undefined;
  /** Frontmatter `denied_outputs` — output kinds the skill keeps under `skill_output/`. */
  deniedOutputs?: SkillDeniedOutput[] | undefined;
  /**
   * Asset embed mode from frontmatter `inject_assets`.
   * When unset, every skill defaults to `none` (compact on-demand file map);
   * only explicit `greedy` / `allowlist` embeds package files
   * (`resolveSkillInjectAssetsMode` in skill-inject-policy.ts).
   */
  injectAssets?: SkillInjectAssetsMode | undefined;
  /** Relative paths allowed when `injectAssets` is `allowlist`. */
  injectAllowlist?: string[] | undefined;
  dependencies?: SkillDependencies | undefined;
  sourceDir: string;
  /** Claude plugin install root — `${CLAUDE_PLUGIN_ROOT}` for plugin skills. */
  pluginRoot?: string | undefined;
  source: SkillSource;
  priority: SkillPriority;
  filePath: string;
  /**
   * Byte offset of `content` inside SKILL.md (i.e. past the frontmatter).
   * Lets a budget-clamped injection hand the model a `read_skill_file`
   * offset into the real file. Undefined when the body was not read from disk.
   */
  contentByteOffset?: number | undefined;
  /** Agent Skills `compatibility` — declared environment requirements. */
  compatibility?: string | undefined;
  /** False when `disable-model-invocation` is set — user-invoked only. */
  modelInvocable?: boolean | undefined;
  /** Autocomplete hint for expected arguments (`argument-hint`). */
  argumentHint?: string | undefined;
  /** False when `user-invocable: false` — hidden from the `/` menu. */
  userInvocable?: boolean | undefined;
  /** Tools removed from the pool while this skill is active (`disallowed-tools`). */
  disallowedTools?: string[] | undefined;
  /** Frontmatter `context: fork` — run as an isolated sub-agent task. */
  executionContext?: SkillExecutionContext | undefined;
  /** Frontmatter `agent` — sub-agent type for a fork skill. */
  agent?: string | undefined;
  /** Frontmatter `hooks` (Claude format); run only for trusted project skills. */
  hooks?: SkillHooksDeclaration | undefined;
  /** Supporting files discovered in the skill directory tree. */
  assetFiles: SkillAsset[];
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Settings for skill discovery and injection. */
export interface SkillSettings {
  enabled: boolean;
  /**
   * Ceiling for loaded skill bodies in the prefix; the effective budget also
   * scales with the live window (`resolveSkillInjectionTokenBudget`).
   */
  tokenBudget: number;
  maxSkillsPerTurn: number;
  discoveryDirs: string[];
  /** Skill ids THIS project switched off: still listed, never offered to the model. */
  projectDisabledSkills?: readonly string[];
}

/** Default skill settings. */
export const DEFAULT_SKILL_SETTINGS: SkillSettings = {
  enabled: true,
  tokenBudget: 32000,
  maxSkillsPerTurn: 5,
  discoveryDirs: [...PROJECT_SKILL_REL_DIRS]
};

// ---------------------------------------------------------------------------
// Injector output
// ---------------------------------------------------------------------------

/** Result of injecting skills into a prompt. */
export interface SkillInjectionResult {
  injected: Skill[];
  promptText: string;
  skipped: Skill[];
}

export interface ActiveSkillSnapshot {
  id: string;
  name: string;
}

/** A skill a tool result delivered: its body (path placeholders resolved) and package root. */
export interface OpenedSkill {
  id: string;
  name: string;
  sourceDir: string;
  body: string;
}
