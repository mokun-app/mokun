/**
 * Skill priority ordering — critical first, then alphabetical by name.
 */

import type { Skill } from "./types.js";

const PRIORITY_ORDER: Record<Skill["priority"], number> = {
  critical: 0,
  high: 1,
  normal: 2,
  low: 3
};

/** Sort skills by priority (critical first), then alphabetically. */
export function sortSkillsByPriority<T extends Pick<Skill, "priority" | "name">>(skills: T[]): T[] {
  return [...skills].sort((a, b) => {
    const diff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });
}
