/**
 * Bounded walk that finds skill package roots (directories holding SKILL.md).
 *
 * Three rules, each closing a class of discovery bug:
 * - A directory that contains SKILL.md is a skill root; the walk never descends
 *   into it, so example/template SKILL.md files inside a package are not
 *   phantom skills.
 * - Symlinks are followed (a skill linked into `~/.claude/skills` is the common
 *   install shape), with a realpath visited-set so a link cycle terminates.
 * - Depth is bounded, so a generic workspace folder like `skills/` cannot turn
 *   discovery into a full-tree crawl.
 *
 * Returned paths keep the spelling they were reached through (not realpath), so
 * containment checks against the skill root see the path the user installed.
 */

import { readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { INSTALL_STAGING_PREFIX } from "./skill-package-source.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { SKILL_FILE } from "../utils/skill-paths.js";

export { SKILL_FILE };

/**
 * Skill roots may sit up to this many directories below a discovery root.
 * @provenance cap
 */
export const MAX_SKILL_DISCOVERY_DEPTH = 4;

const SKIP_DIRS = new Set(["node_modules", ".git", "__pycache__", ".cache"]);

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch (error) {
    noteSuppressedError("skill-discovery-walk.isFile", error, "probe");
    return false;
  }
}

function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch (error) {
    noteSuppressedError("skill-discovery-walk.isDirectory", error, "probe");
    return false;
  }
}

/** Skill root directories under `root` (inclusive), in deterministic name order. */
export function findSkillRootDirs(root: string, maxDepth = MAX_SKILL_DISCOVERY_DEPTH): string[] {
  const out: string[] = [];
  const visited = new Set<string>();

  const walk = (dir: string, depth: number): void => {
    let real: string;
    try {
      real = realpathSync(dir);
    } catch (error) {
      noteSuppressedError("skill-discovery-walk.walk", error, "probe");
      return;
    }
    if (visited.has(real)) return;
    visited.add(real);

    if (isFile(path.join(dir, SKILL_FILE))) {
      out.push(dir);
      return;
    }
    if (depth >= maxDepth) return;

    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("skill-discovery-walk.walk-2", error, "probe");
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(INSTALL_STAGING_PREFIX)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() || (entry.isSymbolicLink() && isDirectory(full))) {
        walk(full, depth + 1);
      }
    }
  };

  walk(root, 0);
  return out;
}
