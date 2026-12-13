import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import {
  openHarnessOwnedDir,
  readHarnessOwnedText
} from "../../tools/workspace-write/harness-fs.js";
import { sanitizeMapPath, pathLeafLooksLikeFile } from "./map-path-sanitizer.js";
import { pathExistsAsFile } from "./path-disk-utils.js";
import { normalizeProjectPath } from "./path-roles.js";
import { inferRoleForStack } from "./stack-profiles.js";
import { packageForPath } from "./monorepo-discovery.js";
import { renderProjectMapMarkdown } from "./render-markdown.js";
import {
  PROJECT_MAP_JSON_REL,
  PROJECT_MAP_MD_REL,
  type ProjectMap,
  type ProjectMapEntry
} from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function projectMapExists(workspaceRoot: string): Promise<boolean> {
  try {
    await access(path.join(workspaceRoot, PROJECT_MAP_JSON_REL), constants.F_OK);
    return true;
  } catch (error) {
    noteSuppressedError("project-map-store.projectMapExists", error, "probe");
    return false;
  }
}

function isValidMap(data: unknown): data is ProjectMap {
  if (!data || typeof data !== "object") return false;
  const m = data as ProjectMap;
  return m.version === 1 && Array.isArray(m.entries) && typeof m.conventions === "object";
}

export function loadProjectMap(workspaceRoot: string): ProjectMap | null {
  try {
    const raw = readHarnessOwnedText(workspaceRoot, PROJECT_MAP_JSON_REL);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidMap(parsed)) return null;
    return normalizeMap(parsed, workspaceRoot);
  } catch (error) {
    noteSuppressedError("project-map-store.loadProjectMap", error, "probe");
    return null;
  }
}

function normalizeMap(map: ProjectMap, workspaceRoot?: string): ProjectMap {
  const entries: ProjectMapEntry[] = [];
  const seen = new Set<string>();
  for (const entry of map.entries) {
    if (!entry?.path || typeof entry.path !== "string") continue;
    const sanitized = sanitizeMapPath(entry.path, workspaceRoot);
    if (!sanitized.path) continue;
    const p = sanitized.path;
    if (seen.has(p)) continue;
    // Maps written before the ledger held only disk facts carry "planned"
    // entries nothing ever removed; they are dropped on load.
    if ((entry.status as string) === "planned") continue;
    seen.add(p);
    entries.push({
      path: p,
      status: entry.status === "forbidden" ? "forbidden" : "exists",
      ...(entry.role ? { role: entry.role } : {}),
      ...(entry.note ? { note: entry.note } : {}),
      ...(entry.package ? { package: normalizeProjectPath(entry.package) } : {})
    });
  }
  return {
    version: 1,
    updatedAt: map.updatedAt ?? new Date().toISOString(),
    ...(map.stack ? { stack: map.stack } : {}),
    ...(map.packages && map.packages.length > 0
      ? {
          packages: map.packages.map((pkg) => ({
            name: pkg.name,
            root: normalizeProjectPath(pkg.root),
            ...(pkg.stack ? { stack: pkg.stack } : {})
          }))
        }
      : {}),
    conventions: {
      ...(map.conventions.naming ? { naming: map.conventions.naming } : {}),
      ...(map.conventions.forbiddenPaths
        ? { forbiddenPaths: map.conventions.forbiddenPaths.map(normalizeProjectPath) }
        : {}),
      ...(map.conventions.canonicalPaths
        ? {
            canonicalPaths: Object.fromEntries(
              Object.entries(map.conventions.canonicalPaths).map(([role, p]) => [
                role,
                normalizeProjectPath(p)
              ])
            )
          }
        : {})
    },
    entries
  };
}

export async function saveProjectMap(workspaceRoot: string, map: ProjectMap): Promise<void> {
  await openHarnessOwnedDir(workspaceRoot, ".mokun");
  const updated: ProjectMap = { ...map, updatedAt: new Date().toISOString() };
  await writeFileAtomicAsync(
    path.join(workspaceRoot, PROJECT_MAP_JSON_REL),
    JSON.stringify(updated, null, 2) + "\n"
  );
  await writeFileAtomicAsync(
    path.join(workspaceRoot, PROJECT_MAP_MD_REL),
    renderProjectMapMarkdown(updated)
  );
}

export function findEntryByPath(map: ProjectMap, relPath: string): ProjectMapEntry | undefined {
  const p = normalizeProjectPath(relPath);
  return map.entries.find((e) => e.path === p);
}

export function upsertEntry(map: ProjectMap, entry: ProjectMapEntry): ProjectMap {
  const p = normalizeProjectPath(entry.path);
  const normalized: ProjectMapEntry = { ...entry, path: p };
  const idx = map.entries.findIndex((e) => e.path === p);
  const entries =
    idx >= 0
      ? map.entries.map((e, i) => (i === idx ? { ...e, ...normalized } : e))
      : [...map.entries, normalized];
  return { ...map, entries };
}

/** Drops entries whose file left the disk; forbidden entries are policy, not facts. */
export async function syncProjectMapFromDisk(
  workspaceRoot: string,
  map: ProjectMap
): Promise<ProjectMap> {
  const entries: ProjectMapEntry[] = [];
  for (const entry of map.entries) {
    if (
      entry.status === "exists" &&
      pathLeafLooksLikeFile(entry.path) &&
      !(await pathExistsAsFile(workspaceRoot, entry.path))
    ) {
      continue;
    }
    entries.push(entry);
  }
  return entries.length === map.entries.length ? map : { ...map, entries };
}

export async function markPathsAfterWrites(workspaceRoot: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  let map = loadProjectMap(workspaceRoot);
  if (!map) return;
  for (const relPath of paths) {
    const sanitized = sanitizeMapPath(relPath, workspaceRoot);
    if (!sanitized.path) continue;
    if (!(await pathExistsAsFile(workspaceRoot, sanitized.path))) continue;
    const p = sanitized.path;
    const pkg = map.packages ? packageForPath(map.packages, p)?.root : undefined;
    const stackId = pkg
      ? (map.packages?.find((item) => item.root === pkg)?.stack ?? map.stack)
      : map.stack;
    const role = inferRoleForStack(p, stackId);
    const existing = findEntryByPath(map, p);
    map = upsertEntry(map, {
      path: p,
      status: "exists",
      ...(role ? { role } : existing?.role ? { role: existing.role } : {}),
      ...(existing?.note ? { note: existing.note } : {}),
      ...(pkg ? { package: pkg } : existing?.package ? { package: existing.package } : {})
    });
  }
  map = await syncProjectMapFromDisk(workspaceRoot, map);
  await saveProjectMap(workspaceRoot, map);
}
