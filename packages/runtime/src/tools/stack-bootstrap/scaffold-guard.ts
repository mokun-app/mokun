import { existsSync } from "node:fs";
import path from "node:path";
import { readBootstrapMarker } from "../../agent/project-map/stack-marker.js";
import type { StackSummary } from "../../agent/project-map/stack-bootstrap-types.js";
import { declaresPackageDependencies, readPackageManifest } from "../project-tooling-probe.js";

/** Scaffold manifest paths (thrash-bump evidence, orphan-stub cleanup). */
const SCAFFOLD_PATH_PATTERNS = [
  /^package\.json$/i,
  /^package-lock\.json$/i,
  /^pnpm-lock\.yaml$/i,
  /^yarn\.lock$/i,
  /^tsconfig(?:\.\w+)?\.json$/i,
  /^next\.config\.(?:ts|js|mjs)$/i,
  /^vite\.config\.(?:ts|js)$/i,
  /^postcss\.config\.(?:mjs|js|cjs)$/i,
  /^tailwind\.config\.(?:ts|js)$/i,
  /^\.npmrc$/i,
  /^pyproject\.toml$/i,
  /^requirements(?:-[\w.-]+)?\.txt$/i,
  /^poetry\.lock$/i,
  /^Cargo\.toml$/i,
  /^Cargo\.lock$/i,
  /^go\.mod$/i,
  /^go\.sum$/i,
  /^Package\.swift$/i,
  /^Package\.resolved$/i,
  /^Gemfile$/i,
  /^Gemfile\.lock$/i,
  /^build\.gradle(?:\.kts)?$/i,
  /^settings\.gradle(?:\.kts)?$/i,
  /^pom\.xml$/i,
  /^mix\.exs$/i,
  /^mix\.lock$/i,
  /^composer\.json$/i,
  /^composer\.lock$/i,
  /^manage\.py$/i,
  /\.xcodeproj\/project\.pbxproj$/i
];

export function normalizeScaffoldRelPath(relPath: string): string {
  return relPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isGreenfieldScaffoldPath(relPath: string): boolean {
  const normalized = normalizeScaffoldRelPath(relPath);
  return SCAFFOLD_PATH_PATTERNS.some((re) => re.test(normalized));
}

export async function isStackBootstrapped(workspaceRoot: string): Promise<boolean> {
  if (await readBootstrapMarker(workspaceRoot)) return true;

  if (
    existsSync(path.join(workspaceRoot, "package.json")) &&
    existsSync(path.join(workspaceRoot, "node_modules"))
  ) {
    return true;
  }
  if (
    existsSync(path.join(workspaceRoot, "Cargo.toml")) &&
    existsSync(path.join(workspaceRoot, "Cargo.lock"))
  ) {
    return true;
  }
  if (
    existsSync(path.join(workspaceRoot, "go.mod")) &&
    existsSync(path.join(workspaceRoot, "go.sum"))
  ) {
    return true;
  }
  if (
    existsSync(path.join(workspaceRoot, ".venv")) &&
    (existsSync(path.join(workspaceRoot, "pyproject.toml")) ||
      existsSync(path.join(workspaceRoot, "requirements.txt")))
  ) {
    return true;
  }
  if (
    existsSync(path.join(workspaceRoot, "Package.swift")) &&
    (existsSync(path.join(workspaceRoot, "Package.resolved")) ||
      existsSync(path.join(workspaceRoot, ".build")))
  ) {
    return true;
  }
  if (
    existsSync(path.join(workspaceRoot, "Gemfile")) &&
    existsSync(path.join(workspaceRoot, "Gemfile.lock"))
  ) {
    return true;
  }
  if (existsSync(path.join(workspaceRoot, "manage.py"))) {
    return true;
  }
  return false;
}

const MANIFEST_PROBE_PATHS = [
  "package.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "requirements.txt",
  "Package.swift",
  "Gemfile",
  "manage.py",
  "build.gradle",
  "build.gradle.kts",
  "pom.xml",
  "mix.exs",
  "composer.json"
] as const;

export function hasAnyScaffoldManifest(workspaceRoot: string): boolean {
  return MANIFEST_PROBE_PATHS.some((rel) => existsSync(path.join(workspaceRoot, rel)));
}

/**
 * Generic scaffold-established signal — superset of catalog-shaped
 * `isStackBootstrapped` so Gradle/Elixir hand-scaffolds can exit greenfield rails.
 */
export async function isScaffoldEstablished(input: {
  workspaceRoot: string;
  sessionSuccessfulToolchainInstall?: boolean;
  harnessVerifiedProgress?: boolean;
  occupancy?: "empty" | "sparse" | "existing";
}): Promise<boolean> {
  if (await isStackBootstrapped(input.workspaceRoot)) return true;
  if (
    input.sessionSuccessfulToolchainInstall === true &&
    hasAnyScaffoldManifest(input.workspaceRoot)
  ) {
    return true;
  }
  if (input.harnessVerifiedProgress === true && input.occupancy === "existing") {
    return true;
  }
  return false;
}

/**
 * Aborted manual Node init: a readable package.json that declares no
 * dependency, no install, no bootstrap marker — the `npm init -y` leftover.
 * Read-only: bootstrap never rewrites a manifest, whatever this says.
 */
export function isAbortedManualNodeInit(workspaceRoot: string): boolean {
  const read = readPackageManifest(workspaceRoot);
  if (read.status === "missing") return false;
  if (existsSync(path.join(workspaceRoot, "node_modules"))) return false;
  if (existsSync(path.join(workspaceRoot, ".mokun", "stack-bootstrap.json"))) return false;
  return read.status === "ok" && !declaresPackageDependencies(read.pkg);
}

/**
 * Whether this submit must stay on the bootstrap rails.
 *
 * Empty/sparse greenfield stays sticky across “mach weiter” until the stack
 * marker exists. An **existing** tree never gets bootstrap as a required next
 * action — the model may still call the tool.
 */
export function resolveGreenfieldBootstrapMode(input: {
  stackBootstrapped: boolean;
  /** Generic scaffold-established signal — preferred over catalog-only marker. */
  scaffoldEstablished?: boolean;
  harnessGreenfield: boolean;
  workspaceRoot: string;
  occupancy?: "empty" | "sparse" | "existing";
}): boolean {
  const established = input.scaffoldEstablished ?? input.stackBootstrapped;
  if (established) return false;
  if (input.occupancy === "existing") return false;
  if (input.harnessGreenfield) return true;
  return isAbortedManualNodeInit(input.workspaceRoot);
}

export type { StackSummary };
