/** The tests a set of changed files can break, as one command. */

import { existsSync } from "node:fs";
import path from "node:path";
import { readPackageManifest } from "./project-tooling-probe.js";
import { testScriptStartsExternalService } from "./test-environment.js";
import { binaryOnPath, isExecutable, resolveNodeBin } from "./project-test-binaries.js";
import {
  hasPythonTestMarker,
  isPythonInterpreter,
  resolvePytestBinary
} from "./project-test-python.js";
import {
  followScriptHandoff,
  resolveProjectTestCommand,
  VITEST_ONE_SHOT_FLAGS,
  type ResolvedProjectTest,
  type SkippedProjectTest
} from "./project-test-resolve.js";

/** Source files whose change can break tests (docs, assets and lockfiles cannot). */
const TESTABLE_SOURCE_RE =
  /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|rb|java|kt|swift|cs|php|ex|exs|dart|scala)$/i;

export function isTestableSourceChange(relPath: string): boolean {
  return TESTABLE_SOURCE_RE.test(relPath) && !/(^|\/)node_modules\//.test(relPath);
}

export type AffectedTestResolution =
  (ResolvedProjectTest & { scope: "affected" | "full" }) | SkippedProjectTest;

/** The folder a test command runs in: the workspace, or the project of its own inside it. */
export function testCommandRoot(root: string, { folder }: ResolvedProjectTest): string {
  return folder ? path.join(root, folder) : root;
}

/**
 * The folder whose runner knows a file: a checkout of its own inside the workspace (a worktree,
 * a clone) or, for Go, the module it belongs to; `""` is the workspace. The workspace's runner
 * refuses such files, and its refusal would read as a failed test.
 */
function testHome(workspaceRoot: string, file: string): string {
  const markers = file.endsWith(".go") ? [".git", "go.mod"] : [".git"];
  for (let dir = path.dirname(file); dir !== "." && dir !== path.dirname(dir);) {
    if (markers.some((name) => existsSync(path.join(workspaceRoot, dir, name)))) return dir;
    dir = path.dirname(dir);
  }
  return "";
}

/**
 * The tests a change can break, as one command: vitest `related`, jest
 * `--findRelatedTests`, the matching pytest files, the touched Go packages.
 * Where no runner can scope by file (cargo, declared commands), the project's
 * full test command runs instead (`scope: "full"`). A change inside a checkout or
 * module of its own is tested there (`folder`).
 */
export async function resolveAffectedTestCommand(
  workspaceRoot: string,
  changedFiles: readonly string[]
): Promise<AffectedTestResolution> {
  const sources = [...new Set(changedFiles.map((p) => p.replace(/^\.\//, "")))].filter(
    isTestableSourceChange
  );
  if (sources.length === 0)
    return { skipped: true, skipReason: "no testable source changed", notApplicable: true };

  const homes = sources.map((p) => testHome(workspaceRoot, p));
  // The workspace's own tests come first; one command covers one project.
  const folder = homes.includes("") ? "" : homes[0]!;
  const inHome = sources.filter((_, index) => homes[index] === folder);
  if (!folder) return resolveTestsIn(workspaceRoot, inHome);
  const root = path.join(workspaceRoot, folder);
  const resolved = await resolveTestsIn(
    root,
    inHome.map((p) => path.relative(folder, p))
  );
  return "skipped" in resolved ? resolved : { ...resolved, folder };
}

async function resolveTestsIn(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution> {
  const scoped =
    (await resolveNodeRelatedTests(workspaceRoot, sources)) ??
    (await resolvePytestRelatedTests(workspaceRoot, sources)) ??
    (await resolveGoPackageTests(workspaceRoot, sources));
  if (scoped) return scoped;

  const full = await resolveProjectTestCommand(workspaceRoot);
  return "skipped" in full ? full : { ...full, scope: "full" };
}

async function resolveNodeRelatedTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const read = readPackageManifest(workspaceRoot);
  if (read.status !== "ok") return null;
  const manifest = read.pkg;
  if (testScriptStartsExternalService(manifest)) return null;
  const scripts: Record<string, unknown> =
    manifest.scripts && typeof manifest.scripts === "object" ? manifest.scripts : {};
  const testScript = followScriptHandoff(scripts, "test").body;
  const jsSources = sources.filter((p) => /\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(p));
  if (jsSources.length === 0) return null;
  const vitest = resolveNodeBin(workspaceRoot, "vitest");
  if (/\bvitest\b/.test(testScript) && vitest && (await isExecutable(vitest))) {
    return {
      command: vitest,
      args: ["related", ...VITEST_ONE_SHOT_FLAGS, ...jsSources],
      label: "vitest-related",
      scope: "affected"
    };
  }
  const jest = resolveNodeBin(workspaceRoot, "jest");
  if (/\bjest\b/.test(testScript) && jest && (await isExecutable(jest))) {
    return {
      command: jest,
      args: ["--findRelatedTests", ...jsSources, "--passWithNoTests"],
      label: "jest-related",
      scope: "affected"
    };
  }
  return null;
}

/** `pkg/mod.py` → `tests/test_mod.py`, `pkg/test_mod.py`, `pkg/mod_test.py` (existing ones only). */
async function resolvePytestRelatedTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const py = sources.filter((p) => p.endsWith(".py"));
  if (py.length === 0 || !hasPythonTestMarker(workspaceRoot)) return null;
  const tests = new Set<string>();
  for (const rel of py) {
    const base = path.basename(rel, ".py");
    const dir = path.dirname(rel);
    if (/^test_|_test$/.test(base)) {
      tests.add(rel);
      continue;
    }
    for (const candidate of [
      path.join(dir, `test_${base}.py`),
      path.join(dir, `${base}_test.py`),
      path.join("tests", `test_${base}.py`),
      path.join(dir, "tests", `test_${base}.py`)
    ]) {
      if (existsSync(path.join(workspaceRoot, candidate))) tests.add(candidate);
    }
  }
  if (tests.size === 0) return null;
  const bin = await resolvePytestBinary(workspaceRoot);
  if (!bin) return null;
  const viaModule = isPythonInterpreter(bin);
  return {
    command: bin,
    args: [...(viaModule ? ["-m", "pytest"] : []), "-q", ...[...tests].sort()],
    label: "pytest-related",
    scope: "affected"
  };
}

async function resolveGoPackageTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const goFiles = sources.filter((p) => p.endsWith(".go"));
  if (goFiles.length === 0 || !existsSync(path.join(workspaceRoot, "go.mod"))) return null;
  const go = await binaryOnPath("go");
  if (!go) return null;
  // Go takes the name of a folder that is gone for an error; the whole suite shows what its loss broke.
  const folders = goFiles
    .map((p) => path.dirname(p))
    .filter((dir) => existsSync(path.join(workspaceRoot, dir)));
  if (folders.length === 0) return null;
  const packages = [...new Set(folders.map((dir) => `./${dir}`.replace(/\/\.$/, "")))];
  return {
    command: go,
    args: ["test", ...packages.sort()],
    label: "go-test-packages",
    scope: "affected"
  };
}
