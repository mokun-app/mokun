import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import {
  findWorkspaceFiles,
  JS_TS_CODE_FILE_RE
} from "../../tools/workspace/workspace-scan-utils.js";
import { discoverMonorepoPackages } from "./monorepo-discovery.js";
import { normalizeProjectPath } from "./path-roles.js";
import { detectWorkspaceStack, PROJECT_ROOT_MANIFESTS } from "./stack-detection.js";
import { getStackProfile } from "./stack-profiles.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import { shouldUseAdvisoryProjectMapLayout } from "../harness-strictness.js";
import {
  loadProjectMap,
  projectMapExists,
  saveProjectMap,
  upsertEntry,
  findEntryByPath,
  syncProjectMapFromDisk
} from "./project-map-store.js";
import { entryFromPath } from "./project-map-entries.js";
import {
  applyStackProfile,
  applyStackProfileForPackage,
  mergePackageLists
} from "./project-map-profiles.js";
import { createEmptyProjectMap, type ProjectMap, type ProjectMapPackage } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface ProjectMapBootstrapOptions {
  servingClass?: ServingClass;
}

const PROJECT_MARKER_PATHS = [...PROJECT_ROOT_MANIFESTS, "index.html", "manage.py"] as const;

async function workspaceHasFilesToSync(workspaceRoot: string): Promise<boolean> {
  const packages = await discoverMonorepoPackages(workspaceRoot);
  if (packages.length > 0) return true;
  for (const rel of PROJECT_MARKER_PATHS) {
    if (await pathExists(workspaceRoot, rel)) return true;
  }
  const codeFiles = await findWorkspaceFiles({
    workspaceRoot,
    limit: 5,
    filePattern: JS_TS_CODE_FILE_RE
  });
  return codeFiles.length > 0;
}

async function discoverKeyPaths(
  workspaceRoot: string,
  profileId: string,
  packageRoot?: string
): Promise<string[]> {
  const scanRoot = packageRoot ? path.join(workspaceRoot, packageRoot) : workspaceRoot;
  const profile = getStackProfile(profileId);
  const fromScan = await findWorkspaceFiles({
    workspaceRoot: scanRoot,
    limit: 120,
    filePattern: JS_TS_CODE_FILE_RE
  });
  const prefix = packageRoot ? `${normalizeProjectPath(packageRoot)}/` : "";
  const key = fromScan
    .filter((p) => profile.keyExistingPatterns.some((re) => re.test(p)))
    .map((p) => (prefix ? `${prefix}${p}` : p));

  const extras: string[] = [];
  const candidates = [
    "index.html",
    "package.json",
    "prisma/schema.prisma",
    "middleware.ts",
    "src/middleware.ts"
  ];
  for (const candidate of candidates) {
    const rel = prefix ? `${prefix}${candidate}` : candidate;
    if (
      candidate !== "package.json" &&
      candidate !== "prisma/schema.prisma" &&
      candidate !== "middleware.ts" &&
      candidate !== "src/middleware.ts" &&
      !profile.keyExistingPatterns.some((re) => re.test(rel))
    ) {
      continue;
    }
    try {
      await access(path.join(scanRoot, candidate), constants.F_OK);
      extras.push(rel);
    } catch (error) {
      noteSuppressedError("project-map-bootstrap.discoverKeyPaths", error, "probe");
    }
  }
  return [...new Set([...key, ...extras])];
}

async function bootstrapPackageEntries(
  workspaceRoot: string,
  map: ProjectMap,
  packages: ProjectMapPackage[],
  options: { mergeOnly?: boolean } = {}
): Promise<ProjectMap> {
  let next: ProjectMap = { ...map, packages: mergePackageLists(map.packages, packages) };
  for (const pkg of packages) {
    const stackId = pkg.stack ?? "generic";
    const onDisk = await discoverKeyPaths(workspaceRoot, stackId, pkg.root);
    for (const relPath of onDisk) {
      if (options.mergeOnly && findEntryByPath(next, relPath)) continue;
      next = upsertEntry(next, entryFromPath(relPath, "exists", next));
    }
    next = applyStackProfileForPackage(next, stackId, pkg.root);
  }
  return next;
}

export function shouldEnableProjectMap(input: {
  userMessage: string;
  mapAlreadyExists?: boolean;
  occupancy?: "empty" | "sparse" | "existing";
}): boolean {
  if (input.mapAlreadyExists) return true;
  return input.occupancy !== undefined && input.occupancy !== "empty";
}

async function pathExists(workspaceRoot: string, relPath: string): Promise<boolean> {
  try {
    await access(path.join(workspaceRoot, relPath), constants.F_OK);
    return true;
  } catch (error) {
    noteSuppressedError("project-map-bootstrap.pathExists", error, "probe");
    return false;
  }
}

export async function refreshProjectMap(
  workspaceRoot: string,
  options: ProjectMapBootstrapOptions & { existing: ProjectMap }
): Promise<ProjectMap> {
  let map: ProjectMap = { ...options.existing };
  const packages = await discoverMonorepoPackages(workspaceRoot);

  if (packages.length > 0) {
    map.stack = map.stack ?? "monorepo-node";
    map = await bootstrapPackageEntries(workspaceRoot, map, packages, { mergeOnly: true });
  } else {
    const stack = map.stack ?? (await detectWorkspaceStack(workspaceRoot));
    map.stack = stack;
    const onDisk = await discoverKeyPaths(workspaceRoot, stack);
    for (const relPath of onDisk) {
      if (!findEntryByPath(map, relPath)) {
        map = upsertEntry(map, entryFromPath(relPath, "exists", map));
      }
    }
    map = applyStackProfile(map, stack);
  }

  const scanned = await findWorkspaceFiles({
    workspaceRoot,
    limit: 150,
    filePattern: JS_TS_CODE_FILE_RE
  });
  for (const relPath of scanned) {
    if (!findEntryByPath(map, relPath)) {
      map = upsertEntry(map, entryFromPath(relPath, "exists", map));
    }
  }

  map = await syncProjectMapFromDisk(workspaceRoot, map);
  await saveProjectMap(workspaceRoot, map);
  return map;
}

export async function ensureProjectMap(
  workspaceRoot: string,
  options: ProjectMapBootstrapOptions
): Promise<{ map: ProjectMap | null; created: boolean; refreshed?: boolean }> {
  const existing = loadProjectMap(workspaceRoot);
  if (existing) {
    const map = await refreshProjectMap(workspaceRoot, {
      ...(options.servingClass !== undefined ? { servingClass: options.servingClass } : {}),
      existing
    });
    return { map, created: false, refreshed: true };
  }

  if (!(await workspaceHasFilesToSync(workspaceRoot))) {
    return { map: null, created: false };
  }

  const packages = await discoverMonorepoPackages(workspaceRoot);
  const stack = packages.length > 0 ? "monorepo-node" : await detectWorkspaceStack(workspaceRoot);
  let map = createEmptyProjectMap(stack);

  if (packages.length > 0) {
    map = await bootstrapPackageEntries(workspaceRoot, map, packages);
  } else {
    const onDisk = await discoverKeyPaths(workspaceRoot, stack);
    for (const relPath of onDisk) {
      map = upsertEntry(map, entryFromPath(relPath, "exists", map));
    }
    map = applyStackProfile(map, stack);
  }

  const scanned = await findWorkspaceFiles({
    workspaceRoot,
    limit: 150,
    filePattern: JS_TS_CODE_FILE_RE
  });
  for (const relPath of scanned) {
    if (!findEntryByPath(map, relPath)) {
      map = upsertEntry(map, entryFromPath(relPath, "exists", map));
    }
  }

  map = await syncProjectMapFromDisk(workspaceRoot, map);
  await saveProjectMap(workspaceRoot, map);
  return { map, created: true };
}

export function formatProjectMapPrompt(map: ProjectMap, servingClass?: ServingClass): string {
  const advisoryLayout = shouldUseAdvisoryProjectMapLayout(servingClass);
  const exists = map.entries.filter((e) => e.status === "exists");
  const forbidden = [
    ...(map.conventions.forbiddenPaths ?? []),
    ...map.entries.filter((e) => e.status === "forbidden").map((e) => e.path)
  ];
  const hasPackages = (map.packages?.length ?? 0) > 0;
  if (
    exists.length === 0 &&
    !hasPackages &&
    Object.keys(map.conventions.canonicalPaths ?? {}).length === 0 &&
    forbidden.length === 0
  ) {
    return "";
  }

  const lines = [
    "## PROJECT MAP",
    "Paths recorded in `.mokun/project-map.json` from disk, plus paths forbidden via `workplan` scope=project_map.",
    ""
  ];

  if (map.stack) lines.push(`Stack: **${map.stack}**`, "");
  if (map.packages && map.packages.length > 0) {
    lines.push("**Monorepo packages:**");
    for (const pkg of map.packages.slice(0, 12)) {
      lines.push(`- \`${pkg.root}\` (${pkg.name}${pkg.stack ? ` · ${pkg.stack}` : ""})`);
    }
    lines.push("");
  }
  const canonical = map.conventions.canonicalPaths;
  if (canonical && Object.keys(canonical).length > 0) {
    lines.push(
      advisoryLayout ? "**Suggested canonical paths:**" : "**Canonical paths (do not duplicate):**"
    );
    for (const [role, p] of Object.entries(canonical).slice(0, 14)) {
      lines.push(`- ${role} → \`${p}\``);
    }
    lines.push("");
  }

  if (exists.length > 0) {
    lines.push(
      `**Exists (${exists.length}):** ${exists
        .slice(0, 20)
        .map((e) => `\`${e.path}\``)
        .join(", ")}${exists.length > 20 ? ", …" : ""}`
    );
  }
  if (forbidden.length > 0) {
    lines.push(
      advisoryLayout
        ? `**Discouraged paths:** ${forbidden.map((p) => `\`${p}\``).join(", ")} (prefer alternatives; run \`workspace_verify_project\` with checks: ["contract"] if you diverge)`
        : `**Forbidden:** ${forbidden.map((p) => `\`${p}\``).join(", ")}`
    );
  }

  lines.push(
    "",
    advisoryLayout
      ? "One role → one path per package is recommended; edit canonical files when they already exist."
      : "One role → one path per package. Edit canonical files instead of creating duplicates (login, middleware, schema, routes)."
  );

  return lines.join("\n");
}

export { projectMapExists };
