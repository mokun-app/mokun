/**
 * Which projects is a change about? Per-project checks (entry files, framework
 * builds, ecosystem builds) run for those only: the project owning each changed
 * file — its nearest enclosing manifest — plus every project that declares a
 * dependency on one of them by name, transitively. Structure decides, never a
 * folder name. Manifests this plane does not read for dependencies (Gemfile,
 * Package.swift, pyproject.toml) scope to the nearest manifest alone.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readPackageManifest } from "./project-tooling-probe.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Files that mark a project root (the runnable-gate's discovery and this scope read the same list). */
export const PROJECT_MANIFEST_FILES = [
  "package.json",
  "Cargo.toml",
  "go.mod",
  "Package.swift",
  "Gemfile",
  "pyproject.toml",
  "requirements.txt"
] as const;

export const PROJECT_MANIFEST_RE = new RegExp(
  `^(?:${PROJECT_MANIFEST_FILES.map((name) => name.replace(/\./g, "\\.")).join("|")})$`
);

interface ProjectIdentity {
  names: string[];
  deps: string[];
}

function nearestProjectRoot(workspaceRoot: string, absFile: string): string {
  let dir = path.dirname(absFile);
  while (dir.startsWith(workspaceRoot) && dir !== workspaceRoot) {
    if (PROJECT_MANIFEST_FILES.some((name) => existsSync(path.join(dir, name)))) return dir;
    dir = path.dirname(dir);
  }
  return workspaceRoot;
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    noteSuppressedError("project-scope.readText", error, "probe");
    return null;
  }
}

function packageJsonIdentity(pkg: Record<string, unknown>): ProjectIdentity {
  const deps = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
    .map((field) => pkg[field])
    .flatMap((value) =>
      value && typeof value === "object" ? Object.keys(value as Record<string, unknown>) : []
    );
  return { names: typeof pkg.name === "string" ? [pkg.name] : [], deps };
}

function goModIdentity(text: string): ProjectIdentity {
  const module = text.match(/^\s*module\s+(\S+)/m)?.[1];
  const deps: string[] = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    const bare = line.replace(/\/\/.*$/, "").trim();
    if (/^require\s*\(/.test(bare)) inBlock = true;
    else if (inBlock && bare === ")") inBlock = false;
    else if (inBlock && bare) deps.push(bare.split(/\s+/)[0]!);
    else {
      const single = bare.match(/^require\s+(\S+)/)?.[1];
      if (single) deps.push(single);
    }
  }
  return { names: module ? [module] : [], deps };
}

function cargoIdentity(text: string): ProjectIdentity {
  const names: string[] = [];
  const deps: string[] = [];
  let section = "";
  for (const line of text.split(/\r?\n/)) {
    const header = line.match(/^\s*\[([^\]]+)\]/)?.[1]?.trim();
    if (header !== undefined) {
      section = header;
      const named = header.match(/(?:^|\.)(?:dev-|build-)?dependencies\.([\w-]+)$/);
      if (named?.[1]) deps.push(named[1]);
      continue;
    }
    const key = line.match(/^\s*([\w-]+)\s*(?:=|\.)/)?.[1];
    if (!key) continue;
    if (section === "package" && key === "name") {
      const value = line.match(/=\s*["']([^"']+)["']/)?.[1];
      if (value) names.push(value);
    } else if (/(?:^|\.)(?:dev-|build-)?dependencies$/.test(section)) {
      deps.push(key);
    }
  }
  return { names, deps };
}

async function readProjectIdentity(dir: string): Promise<ProjectIdentity> {
  const parts: ProjectIdentity[] = [];
  const pkg = readPackageManifest(dir);
  if (pkg.status === "ok") parts.push(packageJsonIdentity(pkg.pkg));
  const goMod = await readText(path.join(dir, "go.mod"));
  if (goMod !== null) parts.push(goModIdentity(goMod));
  const cargo = await readText(path.join(dir, "Cargo.toml"));
  if (cargo !== null) parts.push(cargoIdentity(cargo));
  return {
    names: parts.flatMap((part) => part.names),
    deps: parts.flatMap((part) => part.deps)
  };
}

/**
 * The project roots a change concerns among `candidates` (absolute project
 * directories). `null` when no changed path lies inside the workspace — the
 * caller then keeps every candidate (nothing says what the change is about).
 */
export async function scopeProjectRoots(
  workspaceRoot: string,
  candidates: readonly string[],
  changedPaths: readonly string[]
): Promise<string[] | null> {
  const owners = new Set<string>();
  for (const changed of changedPaths) {
    const abs = path.isAbsolute(changed) ? changed : path.join(workspaceRoot, changed);
    const rel = path.relative(workspaceRoot, abs);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    owners.add(nearestProjectRoot(workspaceRoot, abs));
  }
  if (owners.size === 0) return null;

  const scoped = new Set(owners);
  const identities = new Map<string, ProjectIdentity>();
  for (const dir of new Set([...scoped, ...candidates])) {
    identities.set(dir, await readProjectIdentity(dir));
  }
  for (let grew = true; grew; ) {
    grew = false;
    const names = new Set([...scoped].flatMap((dir) => identities.get(dir)?.names ?? []));
    for (const dir of candidates) {
      if (scoped.has(dir)) continue;
      if (identities.get(dir)?.deps.some((dep) => names.has(dep))) {
        scoped.add(dir);
        grew = true;
      }
    }
  }
  return [...scoped];
}
