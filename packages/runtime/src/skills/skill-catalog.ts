/**
 * The shared skill catalog: what every conversation of one process shares
 * (per-root discovery results and switches, the process root, the surface).
 */

import path from "node:path";
import type { SkillSettings } from "./types.js";
import type { DiscoveredSkillMeta } from "./lazy-loader.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import type { SkillService } from "./service.js";

/** What one project root sees: its discovered skills (global ones included) and its own switches. */
export interface RootSkills {
  /** All discovered skills (metadata only — content resolved lazily at inject time). */
  allMeta: DiscoveredSkillMeta[];
  /** Enable switch and ignore list of THIS project; budget and discovery dirs are shared values. */
  settings: SkillSettings;
}

/**
 * What every conversation of a process shares: one {@link RootSkills} per
 * project root a conversation lives in (a chat runtime serves several), the
 * process root, the surface and the live session views. A switch is per root:
 * a skill disabled in project A stays usable in project B.
 */
export interface SkillCatalog {
  roots: Map<string, RootSkills>;
  /** Settings a root starts with (budget, discovery dirs, the process's switches). */
  defaults: SkillSettings;
  /** The process root: always known, never pruned. */
  baseDir: string;
  surfaceMode: SkillSurfaceMode;
  /** Conversation views; a catalog-wide change (cache clear) reaches each one. */
  members: Set<SkillService>;
  /** Per-root accessors for listing / install / delete without a conversation. */
  projectViews: Map<string, SkillService>;
}

/** A catalog with one root (the process root) and no conversation views yet. */
export function createSkillCatalog(settings: SkillSettings, baseDir: string): SkillCatalog {
  const base = path.resolve(baseDir);
  return {
    roots: new Map([[base, { allMeta: [], settings }]]),
    defaults: { ...settings },
    baseDir: base,
    surfaceMode: "code",
    members: new Set(),
    projectViews: new Map()
  };
}

/** The entry of `root`, created with the catalog's defaults when nobody looked at it yet. */
export function rootSkillsOf(catalog: SkillCatalog, root: string): RootSkills {
  let entry = catalog.roots.get(root);
  if (!entry) {
    entry = { allMeta: [], settings: { ...catalog.defaults } };
    catalog.roots.set(root, entry);
  }
  return entry;
}

/** Drop the roots no conversation looks at any more (the process root stays). */
export function pruneUnusedRoots(catalog: SkillCatalog, memberRoots: Iterable<string>): void {
  const live = new Set([catalog.baseDir, ...memberRoots]);
  for (const root of [...catalog.roots.keys()]) {
    if (live.has(root)) continue;
    catalog.roots.delete(root);
    catalog.projectViews.delete(root);
  }
}
