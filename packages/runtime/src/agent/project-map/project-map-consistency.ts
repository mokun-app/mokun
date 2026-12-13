import path from "node:path";
import { packageForPath } from "./monorepo-discovery.js";
import { pathExistsAsDirectory, pathExistsAsFile } from "./path-disk-utils.js";
import { pathLeafLooksLikeFile, sanitizeMapPath } from "./map-path-sanitizer.js";
import { getStackProfile } from "./stack-profiles.js";
import type { ProjectMap, ProjectMapEntry } from "./types.js";

export interface ProjectMapConsistencyIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  paths: string[];
}

function canonicalHintForRole(map: ProjectMap, roleKey: string): string | undefined {
  const role = roleKey.split("::").pop()!;
  return map.conventions.canonicalPaths?.[role] ?? getStackProfile(map.stack).canonicalPaths[role];
}

function findDuplicateRoles(
  map: ProjectMap,
  entries: ProjectMapEntry[],
  existingPaths: ReadonlySet<string>
): ProjectMapConsistencyIssue[] {
  const byRole = new Map<string, ProjectMapEntry[]>();
  const perDirectory = new Set(getStackProfile(map.stack).perDirectoryRoles ?? []);
  for (const entry of entries) {
    if (!entry.role || entry.status === "forbidden") continue;
    // Ghost exists-claims (deleted files) must not collide with living paths.
    if (entry.status === "exists" && !existingPaths.has(entry.path)) continue;
    const scope = perDirectory.has(entry.role) ? `${path.posix.dirname(entry.path)}::` : "";
    const key = `${scope}${entry.package ? `${entry.package}::${entry.role}` : entry.role}`;
    const list = byRole.get(key) ?? [];
    list.push(entry);
    byRole.set(key, list);
  }
  const issues: ProjectMapConsistencyIssue[] = [];
  for (const [role, roleEntries] of byRole) {
    const active = roleEntries.filter((e) => e.status !== "forbidden");
    if (active.length < 2) continue;
    const canonical = canonicalHintForRole(map, role);
    const roleName = role.split("::").pop()!;
    // Claimants that already exist on disk cannot be re-planned by a map
    // action; only a claim on a path still to be created is the model's to fix.
    const settled = active.every((e) => existingPaths.has(e.path));
    issues.push({
      code: "duplicate-role",
      severity: settled ? "warning" : "error",
      message: canonical
        ? `Role \`${roleName}\` is claimed by multiple paths. Canonical: \`${canonical}\`.`
        : `Role \`${roleName}\` is claimed by multiple paths.`,
      paths: active.map((e) => e.path)
    });
  }
  return issues;
}

function findCrossPackageRoleCollisions(
  map: ProjectMap,
  entries: ProjectMapEntry[]
): ProjectMapConsistencyIssue[] {
  if (!map.packages || map.packages.length < 2) return [];
  const issues: ProjectMapConsistencyIssue[] = [];
  const byRolePackage = new Map<string, Map<string, string[]>>();
  for (const entry of entries) {
    if (!entry.role || entry.status === "forbidden") continue;
    const pkg = entry.package ?? packageForPath(map.packages, entry.path)?.root ?? ".";
    const roleMap = byRolePackage.get(entry.role) ?? new Map<string, string[]>();
    const paths = roleMap.get(pkg) ?? [];
    paths.push(entry.path);
    roleMap.set(pkg, paths);
    byRolePackage.set(entry.role, roleMap);
  }
  for (const [role, pkgMap] of byRolePackage) {
    const pkgRoots = [...pkgMap.keys()];
    if (pkgRoots.length < 2) continue;
    const allPaths = [...pkgMap.values()].flat();
    if (allPaths.length < 2) continue;
    issues.push({
      code: "cross-package-role",
      severity: "warning",
      message: `Role \`${role}\` appears in multiple monorepo packages — ensure each package owns distinct roles.`,
      paths: allPaths.slice(0, 8)
    });
  }
  return issues;
}

function findInvalidMapPaths(map: ProjectMap, workspaceRoot: string): ProjectMapConsistencyIssue[] {
  const issues: ProjectMapConsistencyIssue[] = [];
  for (const entry of map.entries) {
    const result = sanitizeMapPath(entry.path, workspaceRoot);
    if (result.path) continue;
    issues.push({
      code: "invalid-map-path",
      severity: "warning",
      message: `Invalid project-map path (${result.reason ?? "rejected"}): \`${entry.path}\`.`,
      paths: [entry.path]
    });
  }
  return issues;
}

async function findExistsEntriesThatAreDirectories(
  workspaceRoot: string,
  entries: ProjectMapEntry[]
): Promise<ProjectMapConsistencyIssue[]> {
  const issues: ProjectMapConsistencyIssue[] = [];
  for (const entry of entries) {
    if (entry.status !== "exists" || !pathLeafLooksLikeFile(entry.path)) continue;
    const isFile = await pathExistsAsFile(workspaceRoot, entry.path);
    if (isFile) continue;
    if (!(await pathExistsAsDirectory(workspaceRoot, entry.path))) continue;
    issues.push({
      code: "exists-is-directory",
      severity: "error",
      message: `Map marks \`${entry.path}\` as exists but it is a directory, not a file.`,
      paths: [entry.path]
    });
  }
  return issues;
}

export async function runProjectMapConsistencyCheck(input: {
  workspaceRoot: string;
  map: ProjectMap;
}): Promise<ProjectMapConsistencyIssue[]> {
  const existingPaths = new Set<string>();
  for (const entry of input.map.entries) {
    if (await pathExistsAsFile(input.workspaceRoot, entry.path)) existingPaths.add(entry.path);
  }

  return [
    ...findInvalidMapPaths(input.map, input.workspaceRoot),
    ...(await findExistsEntriesThatAreDirectories(input.workspaceRoot, input.map.entries)),
    ...findDuplicateRoles(input.map, input.map.entries, existingPaths),
    ...findCrossPackageRoleCollisions(input.map, input.map.entries)
  ];
}

export function formatConsistencyReport(issues: ProjectMapConsistencyIssue[]): string {
  if (issues.length === 0) {
    return JSON.stringify({
      ok: true,
      issues: [],
      summary: "No project map consistency issues found."
    });
  }
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return JSON.stringify(
    {
      ok: errors.length === 0,
      error_count: errors.length,
      warning_count: warnings.length,
      issues,
      summary:
        errors.length > 0
          ? `${errors.length} consistency error(s) — fix duplicates before adding more files.`
          : `${warnings.length} consistency warning(s) — review before continuing.`
    },
    null,
    2
  );
}
