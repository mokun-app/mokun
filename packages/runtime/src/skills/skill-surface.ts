/**
 * Skill surface (chat vs code) filtering and path-based mode inference.
 */

export type SkillSurfaceMode = "chat" | "code";

/** Whether a skill is visible on the given surface. */
export function skillMatchesSurface(
  skillMode: string | undefined,
  surface: SkillSurfaceMode
): boolean {
  if (!skillMode) return true;
  const normalized = skillMode.trim().toLowerCase();
  if (normalized === "all" || normalized === "any" || normalized === "both") return true;
  return normalized === surface;
}

/** Infer chat/code-only from parent directory names like `.mokun/skills-chat`. */
export function inferSkillModeFromPath(filePath: string): SkillSurfaceMode | undefined {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  if (normalized.includes("/skills-chat/") || normalized.endsWith("/skills-chat")) {
    return "chat";
  }
  if (normalized.includes("/skills-code/") || normalized.endsWith("/skills-code")) {
    return "code";
  }
  return undefined;
}

export function resolveSkillMode(
  frontmatterMode: string | undefined,
  filePath: string
): string | undefined {
  return frontmatterMode ?? inferSkillModeFromPath(filePath);
}

const SURFACES: readonly SkillSurfaceMode[] = ["chat", "code"];

/** True when some surface shows both skills — only then can one id shadow the other. */
export function skillSurfacesOverlap(a: string | undefined, b: string | undefined): boolean {
  return SURFACES.some((s) => skillMatchesSurface(a, s) && skillMatchesSurface(b, s));
}

/**
 * One entry per id as seen from `surface`. Discovery keeps same-id skills whose
 * surfaces are disjoint (`skills-chat/deck` + `skills-code/deck`); every
 * id-keyed consumer reads this projection, so an id names exactly one skill
 * per surface: the one visible there, else the first discovered.
 */
export function projectSkillsOntoSurface<T extends { id: string; mode: string | undefined }>(
  entries: readonly T[],
  surface: SkillSurfaceMode
): T[] {
  const chosen = new Map<string, T>();
  for (const entry of entries) {
    const prev = chosen.get(entry.id);
    if (!prev) chosen.set(entry.id, entry);
    else if (!skillMatchesSurface(prev.mode, surface) && skillMatchesSurface(entry.mode, surface)) {
      chosen.set(entry.id, entry);
    }
  }
  if (chosen.size === entries.length) return [...entries];
  return entries.filter((entry) => chosen.get(entry.id) === entry);
}
