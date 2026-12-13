/**
 * What a project already has: its package manager, an ESLint config, a
 * package.json that is more than a scratch seed. Read-only facts for the
 * verifier and the runners. Nothing here installs a tool or writes a config:
 * the project's tooling is the project's choice, and a check whose tool is
 * missing is skipped.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

export type PackageManager = "pnpm" | "yarn" | "npm";

export function detectPackageManager(workspaceRoot: string): PackageManager {
  if (existsSync(path.join(workspaceRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(path.join(workspaceRoot, "yarn.lock"))) return "yarn";
  return "npm";
}

export function hasEslintConfig(workspaceRoot: string): boolean {
  const candidates = [
    "eslint.config.js",
    "eslint.config.mjs",
    "eslint.config.cjs",
    "eslint.config.ts",
    ".eslintrc",
    ".eslintrc.js",
    ".eslintrc.cjs",
    ".eslintrc.json"
  ];
  return candidates.some((name) => existsSync(path.join(workspaceRoot, name)));
}

export interface PackageJsonShape {
  name?: string;
  private?: boolean;
  type?: string;
  scripts?: Record<string, string>;
  devDependencies?: Record<string, string>;
  dependencies?: Record<string, string>;
}

/** What `readPackageManifest` found at `<dir>/package.json`. */
export type PackageManifestRead =
  | { status: "missing" }
  | { status: "invalid" }
  | { status: "ok"; pkg: PackageJsonShape & Record<string, unknown> };

/** The one reader of a `package.json` (a workspace's or an installed dependency's): parsed object, absent, or unparseable. */
export function readPackageManifest(dir: string): PackageManifestRead {
  let raw: string;
  try {
    raw = readFileSync(path.join(dir, "package.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    noteSuppressedError("project-tooling-probe.readPackageManifest", error, "probe");
    return { status: "invalid" };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) return { status: "ok", pkg: parsed };
  } catch (error) {
    noteSuppressedError("project-tooling-probe.readPackageManifest", error, "probe");
  }
  return { status: "invalid" };
}

/** The parsed manifest, or null when it is absent or unparseable. */
export function readPackageJsonShape(dir: string): PackageJsonShape | null {
  const read = readPackageManifest(dir);
  return read.status === "ok" ? read.pkg : null;
}

/** The package declares something to install; without that, there is no `node_modules` to expect. */
export function declaresPackageDependencies(pkg: PackageJsonShape | null): boolean {
  if (!pkg) return false;
  return (
    Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length > 0
  );
}

/**
 * True when package.json is absent or only a scratch seed (private/type, no
 * deps, no real scripts): such a folder has no dependencies to install and no
 * tooling to expect.
 */
export function isMinimalPackageJsonForTooling(pkg: PackageJsonShape | null): boolean {
  if (!pkg) return true;
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  if (deps.length > 0) return false;
  const scripts = Object.entries(pkg.scripts ?? {}).filter(
    ([, cmd]) => typeof cmd === "string" && cmd.trim().length > 0 && !/^echo\s/i.test(cmd)
  );
  return scripts.length === 0;
}

/** A `package.json` script as the project's own manager runs it. */
export interface ProjectScript {
  name: string;
  /** What the manager runs for it (`pnpm run dev`). */
  command: string;
  /** The script text itself. */
  script: string;
  /** The port the script text declares (`-p 6006`, `--port=4000`, `PORT=3000`); never a tool's default. */
  port?: number;
}

/**
 * Most scripts listed; a monorepo root can hold hundreds.
 * @provenance cap
 */
const PROJECT_SCRIPTS_MAX = 40;

const DECLARED_PORT_RES: readonly RegExp[] = [
  /(?:^|\s)(?:--port|-p)(?:=|\s+)(\d{1,5})(?=\s|$)/,
  /(?:^|\s)PORT=(\d{1,5})(?=\s|$)/
];

/** The port a script text names itself, or undefined. */
export function declaredScriptPort(script: string): number | undefined {
  for (const pattern of DECLARED_PORT_RES) {
    const port = Number(pattern.exec(script)?.[1]);
    if (Number.isInteger(port) && port > 0 && port <= 65_535) return port;
  }
  return undefined;
}

/** The command that runs script `name` with `manager`. */
export function packageScriptCommand(manager: PackageManager, name: string): string {
  return `${manager} run ${name}`;
}

/**
 * The project's `package.json` scripts with the command its own manager runs.
 * A `pre` / `post` hook of another script is left out: the manager runs it by
 * itself. Empty without a readable package.json.
 */
export function listProjectScripts(workspaceRoot: string): ProjectScript[] {
  const read = readPackageManifest(workspaceRoot);
  const scripts = read.status === "ok" ? read.pkg.scripts : undefined;
  if (!isRecord(scripts)) return [];
  const manager = detectPackageManager(workspaceRoot);
  const entries = Object.entries(scripts).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim() !== ""
  );
  const names = new Set(entries.map(([name]) => name));
  const isHook = (name: string): boolean =>
    (name.startsWith("pre") && names.has(name.slice(3))) ||
    (name.startsWith("post") && names.has(name.slice(4)));
  return entries
    .filter(([name]) => !isHook(name))
    .slice(0, PROJECT_SCRIPTS_MAX)
    .map(([name, script]) => {
      const port = declaredScriptPort(script);
      return {
        name,
        command: packageScriptCommand(manager, name),
        script: script.trim(),
        ...(port !== undefined ? { port } : {})
      };
    });
}
