import { access, readdir, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { detectPackageStack } from "./stack-detection.js";
import type { ProjectMapPackage } from "./types.js";
import { normalizeProjectPath } from "./path-roles.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

async function pathExists(absPath: string): Promise<boolean> {
  try {
    await access(absPath, constants.F_OK);
    return true;
  } catch (error) {
    noteSuppressedError("monorepo-discovery.pathExists", error, "probe");
    return false;
  }
}

async function readPackageName(absDir: string): Promise<string | undefined> {
  try {
    const raw = await readFile(path.join(absDir, "package.json"), "utf8");
    const pkg = JSON.parse(raw) as { name?: string };
    return typeof pkg.name === "string" ? pkg.name : undefined;
  } catch (error) {
    noteSuppressedError("monorepo-discovery.readPackageName", error, "probe");
    return undefined;
  }
}

function parsePnpmWorkspacePackages(yaml: string): string[] {
  const roots: string[] = [];
  let inPackages = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^packages\s*:/i.test(line)) {
      inPackages = true;
      continue;
    }
    if (inPackages) {
      if (/^\S/.test(line) && !line.trim().startsWith("-")) break;
      const match = line.match(/^\s*-\s*['"]?([^'"\s#]+)/);
      if (match?.[1]) roots.push(match[1].replace(/['"]$/g, ""));
    }
  }
  return roots;
}

async function expandWorkspaceGlob(workspaceRoot: string, pattern: string): Promise<string[]> {
  if (!pattern.includes("*")) {
    const rel = normalizeProjectPath(pattern);
    return (await pathExists(path.join(workspaceRoot, rel))) ? [rel] : [];
  }
  const base = pattern.split("*")[0]!.replace(/\/$/, "");
  const absBase = path.join(workspaceRoot, base);
  if (!(await pathExists(absBase))) return [];
  const entries = await readdir(absBase, { withFileTypes: true });
  const out: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const rel = normalizeProjectPath(path.join(base, entry.name));
    if (await pathExists(path.join(workspaceRoot, rel, "package.json"))) {
      out.push(rel);
    }
  }
  return out.sort();
}

export async function discoverMonorepoPackages(
  workspaceRoot: string
): Promise<ProjectMapPackage[]> {
  const packageRoots = new Set<string>();

  try {
    const pkgRaw = await readFile(path.join(workspaceRoot, "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw) as { workspaces?: string[] | { packages?: string[] } };
    const patterns = Array.isArray(pkg.workspaces)
      ? pkg.workspaces
      : Array.isArray(pkg.workspaces?.packages)
        ? pkg.workspaces.packages
        : [];
    for (const pattern of patterns) {
      const expanded = await expandWorkspaceGlob(workspaceRoot, pattern);
      for (const root of expanded) packageRoots.add(root);
    }
  } catch (error) {
    // root package.json optional
    noteSuppressedError("monorepo-discovery.discoverMonorepoPackages#1", error, "probe");
  }

  try {
    const yaml = await readFile(path.join(workspaceRoot, "pnpm-workspace.yaml"), "utf8");
    for (const pattern of parsePnpmWorkspacePackages(yaml)) {
      const expanded = await expandWorkspaceGlob(workspaceRoot, pattern);
      for (const root of expanded) packageRoots.add(root);
    }
  } catch (error) {
    // no pnpm workspace
    noteSuppressedError("monorepo-discovery.discoverMonorepoPackages#2", error, "probe");
  }

  if (packageRoots.size === 0) {
    for (const candidate of ["packages", "apps", "libs"]) {
      const abs = path.join(workspaceRoot, candidate);
      if (!(await pathExists(abs))) continue;
      const entries = await readdir(abs, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const rel = normalizeProjectPath(path.join(candidate, entry.name));
        if (await pathExists(path.join(workspaceRoot, rel, "package.json"))) {
          packageRoots.add(rel);
        }
      }
    }
  }

  const packages: ProjectMapPackage[] = [];
  for (const root of [...packageRoots].sort()) {
    const abs = path.join(workspaceRoot, root);
    const name = (await readPackageName(abs)) ?? path.basename(root);
    const stack = await detectPackageStack(workspaceRoot, root);
    packages.push({ name, root, stack });
  }

  if (packages.length > 0) {
    return packages;
  }
  return [];
}

export function packageForPath(
  packages: ProjectMapPackage[],
  relPath: string
): ProjectMapPackage | undefined {
  const p = normalizeProjectPath(relPath);
  let best: ProjectMapPackage | undefined;
  for (const pkg of packages) {
    const root = normalizeProjectPath(pkg.root);
    if (p === root || p.startsWith(`${root}/`)) {
      if (!best || root.length > best.root.length) best = pkg;
    }
  }
  return best;
}
