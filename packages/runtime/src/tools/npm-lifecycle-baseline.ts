import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

import { ensureProjectStateDir, projectStatePath } from "../project-state/project-state-dir.js";
import { readPackageManifest } from "./project-tooling-probe.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

/**
 * The record of lifecycle scripts already reported for a project. It lives in
 * Mokun's project state, which neither a file tool nor the sandboxed shell can
 * write, so removing it cannot make new scripts read as known.
 */
const NPM_LIFECYCLE_BASELINE_ENTRY = "npm-lifecycle-baseline.json";
/** Where the record lived inside the workspace; read once, then removed. */
const WORKSPACE_BASELINE_REL = ".mokun/npm-lifecycle-baseline.json";

const LIFECYCLE_KEYS = ["preinstall", "install", "postinstall", "prepare"] as const;

export interface LifecycleScriptSnapshot {
  source: string;
  scripts: Record<string, string>;
}

export interface NpmLifecycleBaseline {
  version: 1;
  capturedAt: string;
  rootScripts: Record<string, string>;
  packages: LifecycleScriptSnapshot[];
}

export interface LifecycleDiffFinding {
  severity: "error" | "warning";
  message: string;
  source: string;
}

function readLifecycleScripts(packageDir: string): Record<string, string> {
  const read = readPackageManifest(packageDir);
  const scripts: Record<string, string> = {};
  if (read.status !== "ok") return scripts;
  for (const key of LIFECYCLE_KEYS) {
    const value = read.pkg.scripts?.[key];
    if (typeof value === "string" && value.trim()) scripts[key] = value.trim();
  }
  return scripts;
}

/** Installed package directories, scoped ones (`@scope/name`) included, in a stable order. */
function installedPackageNames(nodeModules: string): string[] {
  const names: string[] = [];
  let top: string[];
  try {
    top = readdirSync(nodeModules).sort();
  } catch (error) {
    noteSuppressedError("npm-lifecycle-baseline.installedPackageNames", error, "probe");
    return names;
  }
  for (const name of top) {
    if (name.startsWith(".")) continue;
    if (!name.startsWith("@")) {
      names.push(name);
      continue;
    }
    try {
      for (const member of readdirSync(path.join(nodeModules, name)).sort()) {
        if (!member.startsWith(".")) names.push(`${name}/${member}`);
      }
    } catch (error) {
      noteSuppressedError("npm-lifecycle-baseline.installedPackageNames", error, "probe");
      continue;
    }
  }
  return names;
}

/** Every installed package that declares a lifecycle script: a cap would leave later ones neither baselined nor diffed. */
function scanNodeModulesLifecycle(workspaceRoot: string): LifecycleScriptSnapshot[] {
  const nodeModules = path.join(workspaceRoot, "node_modules");
  if (!existsSync(nodeModules)) return [];

  const packages: LifecycleScriptSnapshot[] = [];
  for (const name of installedPackageNames(nodeModules)) {
    const scripts = readLifecycleScripts(path.join(nodeModules, name));
    if (Object.keys(scripts).length > 0) {
      packages.push({ source: `node_modules/${name}`, scripts });
    }
  }
  return packages;
}

export function captureNpmLifecycleBaseline(workspaceRoot: string): NpmLifecycleBaseline {
  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    rootScripts: readLifecycleScripts(workspaceRoot),
    packages: scanNodeModulesLifecycle(workspaceRoot)
  };
}

function parseBaseline(file: string): NpmLifecycleBaseline | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as NpmLifecycleBaseline;
  } catch (error) {
    noteSuppressedError("npm-lifecycle-baseline.parseBaseline", error, "probe");
    return null;
  }
}

export function loadNpmLifecycleBaseline(
  workspaceRoot: string,
  configDir?: string
): NpmLifecycleBaseline | null {
  const stored = parseBaseline(
    projectStatePath(workspaceRoot, NPM_LIFECYCLE_BASELINE_ENTRY, configDir)
  );
  if (stored) return stored;
  const inWorkspace = path.join(workspaceRoot, WORKSPACE_BASELINE_REL);
  if (!existsSync(inWorkspace)) return null;
  const moved = parseBaseline(inWorkspace);
  if (moved) saveNpmLifecycleBaseline(workspaceRoot, moved, configDir);
  try {
    rmSync(inWorkspace, { force: true });
  } catch (error) {
    noteSuppressedError("npm-lifecycle-baseline.removeWorkspaceCopy", error, "best-effort");
  }
  return moved;
}

export function saveNpmLifecycleBaseline(
  workspaceRoot: string,
  baseline: NpmLifecycleBaseline,
  configDir?: string
): void {
  const dir = ensureProjectStateDir(workspaceRoot, configDir);
  writeFileAtomic(path.join(dir, NPM_LIFECYCLE_BASELINE_ENTRY), JSON.stringify(baseline, null, 2));
}

function scriptMapKey(scripts: Record<string, string>): string {
  return LIFECYCLE_KEYS.map((key) => `${key}=${scripts[key] ?? ""}`).join("|");
}

export function diffNpmLifecycleScripts(
  baseline: NpmLifecycleBaseline | null,
  current: NpmLifecycleBaseline
): LifecycleDiffFinding[] {
  if (!baseline) return [];

  const findings: LifecycleDiffFinding[] = [];
  const baseRoot = scriptMapKey(baseline.rootScripts);
  const currRoot = scriptMapKey(current.rootScripts);
  if (baseRoot !== currRoot) {
    findings.push({
      severity: "warning",
      message: "package.json lifecycle scripts changed since baseline.",
      source: "package.json"
    });
  }

  const baseBySource = new Map(baseline.packages.map((pkg) => [pkg.source, pkg]));
  for (const pkg of current.packages) {
    const prev = baseBySource.get(pkg.source);
    if (!prev) {
      findings.push({
        severity: "warning",
        message: `New lifecycle scripts detected in ${pkg.source}.`,
        source: pkg.source
      });
      continue;
    }
    if (scriptMapKey(prev.scripts) !== scriptMapKey(pkg.scripts)) {
      findings.push({
        severity: "error",
        message: `Lifecycle script changed in ${pkg.source} since baseline.`,
        source: pkg.source
      });
    }
  }

  return findings;
}
