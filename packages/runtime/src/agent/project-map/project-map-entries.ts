import type { ProjectMap, ProjectMapEntry } from "./types.js";
import { normalizeProjectPath } from "./path-roles.js";
import { inferRoleForStack } from "./stack-profiles.js";
import { packageForPath } from "./monorepo-discovery.js";

export function entryFromPath(
  relPath: string,
  status: ProjectMapEntry["status"],
  map: ProjectMap
): ProjectMapEntry {
  const p = normalizeProjectPath(relPath);
  const pkg = map.packages ? packageForPath(map.packages, p)?.root : undefined;
  const stackForPath = pkg
    ? (map.packages?.find((item) => item.root === pkg)?.stack ?? map.stack)
    : map.stack;
  const role = inferRoleForStack(p, stackForPath);
  return {
    path: p,
    status,
    ...(role ? { role } : {}),
    ...(pkg ? { package: pkg } : {})
  };
}
