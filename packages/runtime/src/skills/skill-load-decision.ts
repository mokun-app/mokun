/**
 * The verdict of an explicit `load_skill`: whether the skill may be loaded in
 * this conversation, with the ack or the refusal the model reads.
 */

import type { DiscoveredSkillMeta } from "./lazy-loader.js";
import { skillMatchesSurface, type SkillSurfaceMode } from "./skill-surface.js";

export interface SkillLoadResult {
  success: boolean;
  skillId?: string;
  skillName?: string;
  sourceDir?: string;
  fork?: { agent?: string }; // `context: fork` — the host may run it as a sub-agent (agent/skill-fork.ts)
  message: string;
}

/** What the verdict reads from the conversation. */
export interface SkillLoadState {
  surfaceMode: SkillSurfaceMode;
  /** The skill is active this turn. */
  active: boolean;
  /** User-invoked-only skills the project's structural fact lets the model load. */
  admissible: boolean;
}

/** Decide a `load_skill` of `meta`; the caller marks the skill active on success. */
export function decideSkillLoad(meta: DiscoveredSkillMeta, state: SkillLoadState): SkillLoadResult {
  if (!skillMatchesSurface(meta.mode, state.surfaceMode)) {
    return {
      success: false,
      message: `Skill "${meta.name}" is not available in ${state.surfaceMode} mode.`
    };
  }
  // `disable-model-invocation`: only the user starts it (`/`); a re-load once active is an ack.
  if (meta.modelInvocable === false && !state.active && !state.admissible) {
    const slash = (meta.slashCommand ?? `/${meta.id}`).replace(/^\/?/, "/");
    return {
      success: false,
      message: `Skill "${meta.name}" is user-invoked only — you cannot load it. The user can run ${slash} to use it.`
    };
  }
  return {
    success: true,
    skillId: meta.id,
    skillName: meta.name,
    sourceDir: meta.sourceDir,
    ...(meta.executionContext === "fork" ? { fork: meta.agent ? { agent: meta.agent } : {} } : {}),
    message:
      `Loaded skill "${meta.name}". Package root: ${meta.sourceDir}. ` +
      `Follow its instructions; use read_skill_file for linked files (with \`to\` to copy one into the workspace).`
  };
}
