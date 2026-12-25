import { existsSync } from "node:fs";
import path from "node:path";
import { describeUnavailable } from "../sandbox/run-user-command.js";
import { getStackProfile } from "../agent/project-map/stack-profiles.js";
import { detectWorkspaceStack } from "../agent/project-map/stack-detection.js";
import { pathExistsAsFile } from "../agent/project-map/path-disk-utils.js";
import { findWorkspaceFiles } from "../workspace/workspace-scan-utils.js";
import { PROJECT_MANIFEST_RE, scopeProjectRoots } from "./project-scope.js";
import {
  findNodeModulesRoot,
  runEcosystemRunnableChecks
} from "./stack-bootstrap/ecosystem-runnable-checks.js";
import { buildDeadline, runCommandDetailed } from "./stack-bootstrap/run-command.js";
import type { ProjectVerifyCheck } from "./project-verify-static-checks.js";
import { truncateTrimmed } from "../utils/text-utils.js";
import { needsInstalledPackages } from "./node-modules-need.js";
import {
  declaresPackageDependencies,
  readPackageJsonShape,
  type PackageJsonShape
} from "./project-tooling-probe.js";

const OUTPUT_MAX_CHARS = 1_500;

function pathExists(workspaceRoot: string, rel: string): boolean {
  return existsSync(path.join(workspaceRoot, rel));
}

function firstExistingPath(workspaceRoot: string, candidates: string[]): string | null {
  for (const rel of candidates) {
    if (pathExists(workspaceRoot, rel)) return rel;
  }
  return null;
}

function checkPathPatterns(
  workspaceRoot: string,
  candidatesByPattern: Array<{ label: string; candidates: string[] }>
): ProjectVerifyCheck {
  const missing = candidatesByPattern
    .filter((entry) => !firstExistingPath(workspaceRoot, entry.candidates))
    .map((entry) => entry.label);
  return {
    check: "entry-files",
    success: missing.length === 0,
    output:
      missing.length === 0
        ? "Required entry files present."
        : `Missing required files: ${missing.join(", ")}`
  };
}

/**
 * Per-project runnable checks. With `changedPaths`, only the projects the change
 * is about run them (`project-scope.ts`); without, every discovered project does.
 */
export async function runStackRunnableChecks(
  workspaceRoot: string,
  changedPaths?: readonly string[]
): Promise<ProjectVerifyCheck[]> {
  const checks: ProjectVerifyCheck[] = [];
  const discovered = await discoverRunnableRoots(workspaceRoot);
  const nestedPackages = discovered.roots.some(
    (root) => root !== workspaceRoot && existsSync(path.join(root, "package.json"))
  );
  const scoped = changedPaths?.length
    ? await scopeProjectRoots(workspaceRoot, discovered.roots, changedPaths)
    : null;
  const roots = scoped ?? discovered.roots.slice(0, MAX_RUNNABLE_ROOTS);
  for (const root of roots) {
    if (existsSync(path.join(root, "package.json"))) {
      checks.push(
        ...(await runNodeRunnableChecks(
          root,
          workspaceRoot,
          root === workspaceRoot && nestedPackages
        ))
      );
    }
    checks.push(...(await runEcosystemRunnableChecks(root, workspaceRoot)));
  }
  if (!scoped && (discovered.truncated || discovered.roots.length > MAX_RUNNABLE_ROOTS)) {
    checks.push({
      check: "runnable-roots-truncated",
      success: true,
      skipped: true,
      skipReason: "bounded monorepo discovery limit reached",
      output:
        "Some runnable project roots were not checked because the bounded monorepo scan limit was reached."
    });
  }

  return checks;
}

const MAX_RUNNABLE_ROOTS = 16; // @provenance cap
const MAX_RUNNABLE_SCAN_DEPTH = 4; // @provenance cap
/** Discover bounded package roots in monorepos so each manifest has its own runnable checks. */
async function discoverRunnableRoots(
  workspaceRoot: string
): Promise<{ roots: string[]; truncated: boolean }> {
  const roots = new Set<string>([workspaceRoot]);
  let truncated = false;
  const markerFiles = await findWorkspaceFiles({
    workspaceRoot,
    limit: 257,
    filePattern: PROJECT_MANIFEST_RE
  });
  for (const marker of markerFiles) {
    const root = path.dirname(path.join(workspaceRoot, marker));
    if (
      path.relative(workspaceRoot, root).split(path.sep).filter(Boolean).length >
      MAX_RUNNABLE_SCAN_DEPTH
    ) {
      truncated = true;
      continue;
    }
    roots.add(root);
  }
  if (markerFiles.length === 257) truncated = true;
  const nestedXcodeFiles = await findWorkspaceFiles({
    workspaceRoot,
    limit: 257,
    filePattern: /^(?:project\.pbxproj|contents\.xcworkspacedata)$/
  });
  for (const marker of nestedXcodeFiles) {
    const fullPath = path.join(workspaceRoot, marker);
    const bundleRoot = path.dirname(fullPath);
    const container = path.basename(bundleRoot);
    if (!container || !/\.(?:xcodeproj|xcworkspace)$/.test(container)) continue;
    const root = path.dirname(bundleRoot);
    if (
      path.relative(workspaceRoot, root).split(path.sep).filter(Boolean).length >
      MAX_RUNNABLE_SCAN_DEPTH
    ) {
      truncated = true;
      continue;
    }
    roots.add(root);
  }
  if (nestedXcodeFiles.length === 257) truncated = true;
  return { roots: [...roots], truncated };
}

/** Installed, not needed (`node-modules-need.ts`), or missing. */
async function dependenciesInstalledCheck(
  workspaceRoot: string,
  dependencyBoundary: string,
  pkg: PackageJsonShape
): Promise<ProjectVerifyCheck> {
  const check = "dependencies-installed";
  if (findNodeModulesRoot(workspaceRoot, dependencyBoundary) !== null) {
    return { check, success: true, output: "node_modules present." };
  }
  if (!(await needsInstalledPackages(workspaceRoot, pkg))) {
    return {
      check,
      success: true,
      skipped: true,
      skipReason: "nothing loads the declared dependencies from node_modules",
      notApplicable: true,
      output:
        "node_modules missing, and not needed: no script or source of this package resolves a declared dependency from it."
    };
  }
  return {
    check,
    success: false,
    output:
      "node_modules missing — run npm ci (with lockfile) or npm install before declaring done."
  };
}

async function runNodeRunnableChecks(
  workspaceRoot: string,
  dependencyBoundary = workspaceRoot,
  appLivesInNestedPackage = false
): Promise<ProjectVerifyCheck[]> {
  const checks: ProjectVerifyCheck[] = [];

  if (existsSync(path.join(workspaceRoot, "package.json"))) {
    const pkg = readPackageJsonShape(workspaceRoot);
    // A package without dependencies has no node_modules to install, whatever
    // scripts it runs (`node --test`): requiring one forced install storms.
    if (!declaresPackageDependencies(pkg)) {
      checks.push({
        check: "dependencies-installed",
        success: true,
        skipped: true,
        skipReason: "package.json declares no dependencies",
        notApplicable: true,
        output: "No dependencies declared — skipped node_modules requirement."
      });
    } else {
      checks.push(await dependenciesInstalledCheck(workspaceRoot, dependencyBoundary, pkg!));
    }
  }

  const stackId = await detectWorkspaceStack(workspaceRoot);
  const profile = getStackProfile(stackId);

  const entryFiles = profile.runnable?.entryFiles;
  // A workspace-root manifest beside nested packages is a tool or workspace
  // root: its stack's entry layout is only demanded where a source folder exists.
  const layoutPresent = entryFiles?.some((entry) =>
    entry.candidates.some((rel) => pathExists(workspaceRoot, path.dirname(rel)))
  );
  if (entryFiles && entryFiles.length > 0 && (layoutPresent || !appLivesInNestedPackage)) {
    const entryCheck = checkPathPatterns(workspaceRoot, entryFiles);
    const checkName = profile.runnable?.entryCheckName ?? entryCheck.check;
    checks.push({ ...entryCheck, check: checkName });
  }

  if (profile.runnable?.frameworkBuild === "nextjs") {
    checks.push(...(await runNextjsBuildChecks(workspaceRoot, dependencyBoundary)));
  }

  return checks;
}

/**
 * Next.js-specific runnable verification (root page is a file, production build,
 * root route compiles). Selected by `runnable.frameworkBuild === "nextjs"`, so the
 * framework name lives in exactly one handler instead of scattered id checks.
 */
async function runNextjsBuildChecks(
  workspaceRoot: string,
  dependencyBoundary = workspaceRoot
): Promise<ProjectVerifyCheck[]> {
  const checks: ProjectVerifyCheck[] = [];
  const hasLayout = firstExistingPath(workspaceRoot, ["src/app/layout.tsx", "src/app/layout.jsx"]);
  const hasPage = firstExistingPath(workspaceRoot, ["src/app/page.tsx", "src/app/page.jsx"]);

  if (hasPage) {
    const pageIsFile = await pathExistsAsFile(workspaceRoot, hasPage);
    checks.push({
      check: "nextjs-root-page-is-file",
      success: pageIsFile,
      output: pageIsFile
        ? "Root page is a regular file."
        : `${hasPage} is not a file (likely a directory from mkdir -p on a file path).`
    });
  }

  if (!hasLayout || !hasPage || !findNodeModulesRoot(workspaceRoot, dependencyBoundary)) {
    return checks;
  }

  const pkg = readPackageJsonShape(workspaceRoot);
  const buildScript = pkg?.scripts?.build;
  if (!buildScript || /^echo\s/i.test(buildScript)) return checks;

  const modulesRoot = findNodeModulesRoot(workspaceRoot, dependencyBoundary);
  const localNext = modulesRoot ? path.join(modulesRoot, "node_modules", ".bin", "next") : "";
  const cmd = existsSync(localNext) ? localNext : "npm";
  const args = existsSync(localNext) ? ["build"] : ["run", "build"];
  const outcome = await runCommandDetailed(cmd, args, workspaceRoot, buildDeadline("next-build"));
  const result = outcome.result;
  if (!result) {
    checks.push({
      check: "next-build",
      success: true,
      skipped: true,
      skipReason: describeUnavailable("next build", outcome),
      unavailable: true,
      output: ""
    });
    return checks;
  }

  const output = truncateTrimmed(`${result.stdout}\n${result.stderr}`, OUTPUT_MAX_CHARS);
  checks.push({
    check: "next-build",
    success: result.code === 0,
    output: output || (result.code === 0 ? "next build succeeded." : "next build failed.")
  });
  if (result.code === 0) {
    const rootBuilt =
      existsSync(path.join(workspaceRoot, ".next/server/app/page.js")) ||
      existsSync(path.join(workspaceRoot, ".next/server/app/page.jsx"));
    checks.push({
      check: "nextjs-root-route",
      success: rootBuilt,
      output: rootBuilt
        ? "Root route compiled in production build."
        : "Production build missing app/page — GET / will 404."
    });
  }
  return checks;
}
