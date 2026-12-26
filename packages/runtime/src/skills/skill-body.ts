/** Skill body preparation and the keys the injection cache is built on. */

import fs from "node:fs";
import type { Skill, SkillSettings } from "./types.js";
import { wrapSkillBody } from "./skill-history.js";
import { injectSkills } from "./injector.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import { resolveSkillBody, resolveSkillContent, type DiscoveredSkillMeta } from "./lazy-loader.js";
import { metadataToSkill } from "./skill-metadata.js";
import { substituteSkillPathPlaceholders } from "./skill-path-resolve.js";
import { formatSkillArgumentBinding } from "./skill-arguments.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Current mtime of a skill file for cache-key purposes; 0 when unreadable. */
export function statMtimeMs(filePath: string): number {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch (error) {
    noteSuppressedError("skill-body.statMtimeMs", error, "probe");
    return 0;
  }
}

/**
 * Body preprocessing before the model sees a skill: path placeholders only
 * (stable per skill). `$ARGUMENTS` / `$N` stay literal so the prefix is
 * byte-stable across invocations; their values travel append-only in the
 * invocation's command context (`formatSkillArgumentBinding`).
 */
export function prepareSkillBody(skill: Skill, projectDir: string): Skill {
  skill.content = substituteSkillPathPlaceholders(skill.content, {
    skillDir: skill.sourceDir,
    projectDir,
    skillId: skill.id,
    source: skill.source,
    ...(skill.pluginRoot ? { pluginRoot: skill.pluginRoot } : {})
  });
  return skill;
}

/** Argument binding for one user invocation; undefined when the body has no placeholders. */
export function invocationArgumentBinding(
  meta: DiscoveredSkillMeta,
  rawArguments: string
): string | undefined {
  try {
    const body = resolveSkillBody(meta);
    return formatSkillArgumentBinding(meta.id, body, rawArguments, {
      argumentHint: meta.argumentHint
    });
  } catch (error) {
    noteSuppressedError("skill-body.invocationArgumentBinding", error, "probe");
    return undefined; // unreadable SKILL.md: the body injection reports it
  }
}

/**
 * Cache key of one rendered body: skill file mtime, surface, effective budget
 * and project root (path placeholders). Invocation arguments never enter the
 * body (`prepareSkillBody`).
 */
export function skillBodyCacheKey(
  meta: DiscoveredSkillMeta,
  surfaceMode: string,
  tokenBudget: number,
  baseDir: string
): string {
  return `${meta.id}@${statMtimeMs(meta.filePath)}:${surfaceMode}:${tokenBudget}:${baseDir}`;
}

/** A skill with its body resolved (path placeholders substituted) and no asset scan. */
export function lightSkillWithBody(meta: DiscoveredSkillMeta, projectDir: string): Skill {
  const skill = metadataToSkill(meta);
  skill.content = resolveSkillBody(meta);
  skill.assetFiles = [];
  return prepareSkillBody(skill, projectDir);
}

/** Format prepared skill bodies into the prompt block, within the settings' budget. */
export function renderSkillBodies(
  skills: Skill[],
  settings: SkillSettings,
  surfaceMode: SkillSurfaceMode,
  workspaceRoot: string
): { block: string; injected: Skill[] } {
  const { result } = injectSkills(skills, settings, "", surfaceMode, { workspaceRoot });
  return { block: result.promptText, injected: result.injected };
}

/** The delimited body text; empty when the scaffold does not fit the budget or SKILL.md is unreadable. */
export function renderDelimitedSkillBody(
  meta: DiscoveredSkillMeta,
  settings: SkillSettings,
  surfaceMode: SkillSurfaceMode,
  baseDir: string
): string {
  try {
    const { block, injected } = renderSkillBodies(
      [prepareSkillBody(resolveSkillContent(meta), baseDir)],
      settings,
      surfaceMode,
      baseDir
    );
    return injected.length > 0 && block ? wrapSkillBody(meta.id, block) : "";
  } catch (error) {
    noteSuppressedError("skill-body.renderBody", error, "best-effort");
    return "";
  }
}
