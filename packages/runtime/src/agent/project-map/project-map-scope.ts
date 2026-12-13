import type { ProjectMap, ProjectMapEntry } from "./types.js";
import { normalizeProjectPath } from "./path-roles.js";
import { packageForPath } from "./monorepo-discovery.js";
import { findEntryByPath } from "./project-map-store.js";

/** Scoped role key for monorepo canonical paths — `packages/web::auth.login`. */
export function packageRoleKey(packageRoot: string | undefined, role: string): string {
  const root = packageRoot ? normalizeProjectPath(packageRoot) : "";
  return root ? `${root}::${role}` : role;
}

export function packageRootForPath(map: ProjectMap, relPath: string): string | undefined {
  const entry = findEntryByPath(map, relPath);
  if (entry?.package) return entry.package;
  return map.packages ? packageForPath(map.packages, relPath)?.root : undefined;
}

export function resolveCanonicalPath(
  map: ProjectMap,
  role: string,
  packageRoot?: string
): string | undefined {
  const scoped = packageRoleKey(packageRoot, role);
  return (
    map.conventions.canonicalPaths?.[scoped] ??
    (packageRoot ? undefined : map.conventions.canonicalPaths?.[role])
  );
}

export function findEntryByScopedRole(
  map: ProjectMap,
  role: string,
  packageRoot?: string
): ProjectMapEntry | undefined {
  const root = packageRoot ? normalizeProjectPath(packageRoot) : undefined;
  const matches = map.entries.filter(
    (entry) => entry.role === role && entry.status !== "forbidden"
  );
  if (!root) {
    return matches.find((entry) => !entry.package) ?? matches[0];
  }
  return (
    matches.find((entry) => entry.package === root) ??
    matches.find((entry) => entry.path === root || entry.path.startsWith(`${root}/`))
  );
}

export function prefixProfilePath(packageRoot: string, relPath: string): string {
  const root = normalizeProjectPath(packageRoot);
  const rel = normalizeProjectPath(relPath);
  if (rel === root || rel.startsWith(`${root}/`)) return rel;
  return `${root}/${rel}`;
}
