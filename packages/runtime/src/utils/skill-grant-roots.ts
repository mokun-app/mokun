import path from "node:path";
import { isPathInsideRoot } from "./path-inside-root.js";
import { getHomeDir } from "./skill-paths.js";

export interface SkillPathLookup {
  id: string;
  /** Display name — models often pass it as `skill_id`. */
  name?: string | undefined;
  /** Ids earlier Mokun versions derived (lowercased display name). */
  legacyIds?: string[] | undefined;
  sourceDir: string;
  /** Where the skill was discovered — project skills get their own state dir. */
  source?: string | undefined;
  /** Claude plugin install root for plugin skills; standalone skills have none. */
  pluginRoot?: string | undefined;
}

/**
 * Folders a readable skill grants read access to: its package and its plugin
 * install root. A root that holds the home folder (a SKILL.md dropped in `~`)
 * would grant the whole account, so it grants nothing.
 */
export function skillGrantRoots(skills: readonly SkillPathLookup[]): string[] {
  const home = getHomeDir();
  const roots = skills.flatMap((skill) => [skill.sourceDir, skill.pluginRoot ?? ""]);
  return [...new Set(roots.filter(Boolean).map((root) => path.resolve(root)))].filter(
    (root) => !home || !isPathInsideRoot(root, path.resolve(home))
  );
}
