import type { ProjectMap, ProjectMapPackage } from "./types.js";
import { getStackProfile } from "./stack-profiles.js";
import { packageRoleKey, prefixProfilePath } from "./project-map-scope.js";

export function applyStackProfile(map: ProjectMap, stackId: string | undefined): ProjectMap {
  return applyStackProfileForPackage(map, stackId, undefined);
}

export function applyStackProfileForPackage(
  map: ProjectMap,
  stackId: string | undefined,
  packageRoot?: string
): ProjectMap {
  if (!stackId || stackId === "monorepo-node" || stackId === "generic") {
    return map;
  }

  const profile = getStackProfile(stackId);
  const canonicalPaths: Record<string, string> = {
    ...map.conventions.canonicalPaths
  };

  const next: ProjectMap = {
    ...map,
    conventions: {
      ...map.conventions,
      canonicalPaths
    }
  };

  for (const [role, profilePath] of Object.entries(profile.canonicalPaths)) {
    const canonicalPath = packageRoot ? prefixProfilePath(packageRoot, profilePath) : profilePath;
    const scopedRole = packageRoleKey(packageRoot, role);

    const existingForRole = next.entries.find(
      (entry) =>
        entry.role === role &&
        entry.status === "exists" &&
        (!packageRoot || entry.package === packageRoot || entry.path.startsWith(`${packageRoot}/`))
    );
    if (existingForRole) {
      canonicalPaths[scopedRole] = existingForRole.path;
      continue;
    }

    const existingAtPath = next.entries.find(
      (entry) => entry.path === canonicalPath && entry.status === "exists"
    );
    if (existingAtPath) {
      canonicalPaths[scopedRole] = existingAtPath.path;
    }
  }

  next.conventions.canonicalPaths = canonicalPaths;
  return next;
}

export function mergePackageLists(
  existing: ProjectMapPackage[] | undefined,
  discovered: ProjectMapPackage[]
): ProjectMapPackage[] {
  const byRoot = new Map<string, ProjectMapPackage>();
  for (const pkg of existing ?? []) {
    byRoot.set(pkg.root, pkg);
  }
  for (const pkg of discovered) {
    const prev = byRoot.get(pkg.root);
    byRoot.set(pkg.root, prev ? { ...prev, ...pkg, name: pkg.name || prev.name } : pkg);
  }
  return [...byRoot.values()].sort((a, b) => a.root.localeCompare(b.root));
}
