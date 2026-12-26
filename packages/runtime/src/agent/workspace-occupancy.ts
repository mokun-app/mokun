// ── Workspace occupancy ─────────────────────────────────────────────────────
// What a workspace folder holds: code, specs, a manifest, or nothing yet.
import path from "node:path";
import type { WorkspaceOccupancy } from "./task-harness/task-harness-types.js";
import {
  findWorkspaceFiles,
  DEFAULT_SCAN_IGNORED_DIRS,
  REPO_CONTEXT_MAP_FILE_RE,
  normalizeRelPath
} from "../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_ROOT_MANIFESTS } from "./project-map/stack-detection.js";
import { access, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import type { WorkspaceScanSnapshot } from "./workspace-scan-cache.js";
import { discoverMonorepoPackages } from "./project-map/monorepo-discovery.js";

const SPEC_MARKDOWN_BASENAMES =
  /^(?:design[_-]?document|spec(?:ification)?|requirements|blueprint|plan|readme)\.md$/i;

const MARKDOWN_FILE_RE = /\.md$/i;

export function isSpecMarkdownPath(relPath: string): boolean {
  const base = path.posix.basename(relPath.replace(/\\/g, "/"));
  return SPEC_MARKDOWN_BASENAMES.test(base) || base.toLowerCase().endsWith("-spec.md");
}

/**
 * A README describes the tree it sits in; it is a brief only where no code
 * speaks for the tree. The named spec / requirements / plan documents stay
 * specs on any tree.
 */
function specPathsForOccupancy(occupancy: WorkspaceOccupancy, paths: readonly string[]): string[] {
  if (occupancy !== "existing") return [...paths];
  return paths.filter((rel) => !/^readme\.md$/i.test(path.posix.basename(rel)));
}

export async function findSpecMarkdownFiles(workspaceRoot: string): Promise<string[]> {
  try {
    const markdownFiles = await findWorkspaceFiles({
      workspaceRoot,
      limit: 40,
      filePattern: MARKDOWN_FILE_RE
    });
    return markdownFiles.filter(isSpecMarkdownPath).sort();
  } catch (error) {
    noteSuppressedError("greenfield-task-detection.findSpecMarkdownFiles", error, "probe");
    return [];
  }
}

async function hasProjectManifest(workspaceRoot: string): Promise<boolean> {
  for (const manifest of PROJECT_ROOT_MANIFESTS) {
    try {
      await access(path.join(workspaceRoot, manifest), constants.F_OK);
      return true;
    } catch (error) {
      // missing this manifest
      noteSuppressedError("greenfield-task-detection.hasProjectManifest", error, "probe");
    }
  }
  return false;
}

const BOOTSTRAP_CODE_SAMPLE_LIMIT = 40;

// @provenance cap
const BOOTSTRAP_SPEC_SAMPLE_LIMIT = 40;

// @provenance cap
/** Minimum sampled code files before occupancy is `existing`. */
const MIN_CODE_FILES_FOR_EXISTING = 3;

const MONOREPO_PACKAGE_SAMPLE_LIMIT = 4;

// @provenance cap

const DOC_ROOT_BASENAMES = new Set([
  "readme",
  "readme.md",
  "license",
  "license.md",
  "licence",
  "licence.md",
  "changelog",
  "changelog.md",
  "contributing",
  "contributing.md",
  "code_of_conduct.md",
  "authors",
  "authors.md",
  "copying",
  "notice"
]);

function isDocumentationOnlyRoot(visibleNames: string[]): boolean {
  if (visibleNames.length === 0) return false;
  return visibleNames.every((name) => DOC_ROOT_BASENAMES.has(name.toLowerCase()));
}

function resolveOccupancyFromCodeSample(input: {
  codeFileCount: number;
  visibleNames: string[];
}): WorkspaceOccupancy {
  if (input.codeFileCount >= MIN_CODE_FILES_FOR_EXISTING) return "existing";
  if (input.codeFileCount > 0) return "sparse";
  if (input.visibleNames.length === 0) return "empty";
  if (isDocumentationOnlyRoot(input.visibleNames)) return "empty";
  return "sparse";
}

/**
 * Submit-scoped occupancy fact for the ephemeral tail.
 * Not a tool-surface key and not a bootstrap `tool_choice`.
 */
export function formatOccupancyTailNotice(occupancy: WorkspaceOccupancy): string | undefined {
  if (occupancy === "existing") {
    return "[WORKSPACE OCCUPANCY] existing project: build on its structure, do not scaffold a new one.";
  }
  return undefined;
}

async function listVisibleRootEntries(workspaceRoot: string): Promise<string[]> {
  try {
    const entries = await readdir(workspaceRoot, { withFileTypes: true });
    return entries
      .filter((e) => !e.name.startsWith(".") && e.name !== "node_modules")
      .map((e) => e.name);
  } catch (error) {
    noteSuppressedError("greenfield-task-detection.listVisibleRootEntries", error, "probe");
    return [];
  }
}

async function sampleWorkspaceCodeAndSpec(
  workspaceRoot: string,
  limits: { codeLimit: number; specLimit: number }
): Promise<{ codeFiles: string[]; specPaths: Set<string> }> {
  const codeFiles: string[] = [];
  const specPaths = new Set<string>();
  const queue: Array<{ abs: string; rel: string }> = [{ abs: workspaceRoot, rel: "" }];
  const ignoredDirs = DEFAULT_SCAN_IGNORED_DIRS;

  while (
    queue.length > 0 &&
    (codeFiles.length < limits.codeLimit || specPaths.size < limits.specLimit)
  ) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.abs, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("greenfield-task-detection.sampleWorkspaceCodeAndSpec", error, "probe");
      continue;
    }

    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".")) continue;
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      const abs = path.join(current.abs, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) queue.push({ abs, rel });
        continue;
      }
      if (codeFiles.length < limits.codeLimit && REPO_CONTEXT_MAP_FILE_RE.test(entry.name)) {
        codeFiles.push(normalizeRelPath(rel));
      }
      if (specPaths.size < limits.specLimit && MARKDOWN_FILE_RE.test(entry.name)) {
        const normalized = normalizeRelPath(rel);
        if (isSpecMarkdownPath(normalized)) specPaths.add(normalized);
      }
      if (codeFiles.length >= limits.codeLimit && specPaths.size >= limits.specLimit) {
        break;
      }
    }
  }

  return { codeFiles, specPaths };
}

async function countMonorepoCodeSample(
  workspaceRoot: string,
  packages: Array<{ root: string }>
): Promise<number> {
  let codeCount = 0;
  for (const pkg of packages.slice(0, MONOREPO_PACKAGE_SAMPLE_LIMIT)) {
    const files = await findWorkspaceFiles({
      workspaceRoot: path.join(workspaceRoot, pkg.root),
      limit: MIN_CODE_FILES_FOR_EXISTING - codeCount,
      filePattern: REPO_CONTEXT_MAP_FILE_RE
    });
    codeCount += files.length;
    if (codeCount >= MIN_CODE_FILES_FOR_EXISTING) break;
  }
  return codeCount;
}

async function scanManifestWorkspaceSnapshot(
  workspaceRoot: string
): Promise<WorkspaceScanSnapshot> {
  const packages = await discoverMonorepoPackages(workspaceRoot);
  let codeFileCount = 0;
  let specPaths = new Set<string>();

  if (packages.length > 0) {
    codeFileCount = await countMonorepoCodeSample(workspaceRoot, packages);
    if (codeFileCount < MIN_CODE_FILES_FOR_EXISTING) {
      const rootSample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
        codeLimit: MIN_CODE_FILES_FOR_EXISTING - codeFileCount,
        specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
      });
      codeFileCount += rootSample.codeFiles.length;
      specPaths = rootSample.specPaths;
    }
  } else {
    const sample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
      codeLimit: BOOTSTRAP_CODE_SAMPLE_LIMIT,
      specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
    });
    codeFileCount = sample.codeFiles.length;
    specPaths = sample.specPaths;
  }

  const visibleNames = await listVisibleRootEntries(workspaceRoot);
  const occupancy = resolveOccupancyFromCodeSample({ codeFileCount, visibleNames });
  const specMarkdownPaths = specPathsForOccupancy(
    occupancy,
    specPaths.size > 0 ? [...specPaths].sort() : await findSpecMarkdownFiles(workspaceRoot)
  );

  return {
    occupancy,
    specMarkdownPaths,
    codeFileSampleCount:
      codeFileCount >= MIN_CODE_FILES_FOR_EXISTING ? MIN_CODE_FILES_FOR_EXISTING : codeFileCount
  };
}

/**
 * One submit-start workspace walk — occupancy, spec paths, and repo-map sample
 * count. Manifest repos sample package roots first (10k-file monorepos stay fast).
 */
export async function scanWorkspaceBootstrapSnapshot(
  workspaceRoot: string
): Promise<WorkspaceScanSnapshot> {
  if (await hasProjectManifest(workspaceRoot)) {
    return scanManifestWorkspaceSnapshot(workspaceRoot);
  }

  const sample = await sampleWorkspaceCodeAndSpec(workspaceRoot, {
    codeLimit: BOOTSTRAP_CODE_SAMPLE_LIMIT,
    specLimit: BOOTSTRAP_SPEC_SAMPLE_LIMIT
  });
  const visibleNames = await listVisibleRootEntries(workspaceRoot);
  const occupancy = resolveOccupancyFromCodeSample({
    codeFileCount: sample.codeFiles.length,
    visibleNames
  });

  return {
    occupancy,
    specMarkdownPaths: specPathsForOccupancy(occupancy, [...sample.specPaths].sort()),
    codeFileSampleCount:
      sample.codeFiles.length >= MIN_CODE_FILES_FOR_EXISTING
        ? MIN_CODE_FILES_FOR_EXISTING
        : sample.codeFiles.length
  };
}

export async function isSparseWorkspace(workspaceRoot: string): Promise<boolean> {
  const occupancy = await resolveWorkspaceOccupancy(workspaceRoot);
  return occupancy === "empty" || occupancy === "sparse";
}

/** Canonical occupancy — routes through `scanWorkspaceBootstrapSnapshot`. */
export async function resolveWorkspaceOccupancy(
  workspaceRoot: string
): Promise<WorkspaceOccupancy> {
  const snapshot = await scanWorkspaceBootstrapSnapshot(workspaceRoot);
  return snapshot.occupancy;
}
