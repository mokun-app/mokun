import { existsSync } from "node:fs";
import path from "node:path";
import {
  loadProjectMap,
  saveProjectMap,
  syncProjectMapFromDisk
} from "../../agent/project-map/project-map-store.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { getNodeStackManifest } from "./node-manifest.js";
import { runCommand, tailOutput } from "./run-command.js";
import { sanitizeProjectName, writeScaffoldFiles } from "./scaffold-utils.js";
import type {
  BootstrapStackResult,
  StackId
} from "../../agent/project-map/stack-bootstrap-types.js";
import { stackFamily } from "../../agent/project-map/stack-selection.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { readPackageJsonShape, readPackageManifest } from "../project-tooling-probe.js";
import { isRecord } from "../../utils/unknown-record.js";

/** `existing` plus every field and dependency it does not declare; nothing it declares changes. */
export function mergeMissingManifestFields(
  existing: Record<string, unknown>,
  additions: {
    name: string;
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  }
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  if (merged.name === undefined) merged.name = additions.name;
  for (const field of ["scripts", "dependencies", "devDependencies"] as const) {
    const own = merged[field] === undefined ? {} : merged[field];
    if (!isRecord(own)) continue;
    const missing = Object.entries(additions[field]).filter(([key]) => !(key in own));
    if (missing.length > 0) merged[field] = { ...own, ...Object.fromEntries(missing) };
  }
  return merged;
}

/** Write `package.json`, or add what an existing one lacks. */
async function writeNodePackageJson(
  workspaceRoot: string,
  projectName: string,
  manifest: NonNullable<ReturnType<typeof getNodeStackManifest>>,
  hasPkg: boolean
): Promise<"written" | "unchanged" | "unreadable"> {
  const manifestPath = path.join(workspaceRoot, "package.json");
  if (!hasPkg) {
    const pkg = {
      name: projectName,
      version: "0.1.0",
      private: true,
      scripts: manifest.scripts,
      dependencies: manifest.dependencies,
      devDependencies: manifest.devDependencies
    };
    await writeFileAtomicAsync(manifestPath, JSON.stringify(pkg, null, 2) + "\n", {
      durable: false
    });
    return "written";
  } else {
    // An existing manifest is the user's: only keys it lacks are added.
    const read = readPackageManifest(workspaceRoot);
    if (read.status !== "ok") return "unreadable";
    const merged = mergeMissingManifestFields(read.pkg, {
      name: projectName,
      scripts: manifest.scripts,
      dependencies: manifest.dependencies,
      devDependencies: manifest.devDependencies
    });
    if (JSON.stringify(merged) !== JSON.stringify(read.pkg)) {
      await writeFileAtomicAsync(manifestPath, JSON.stringify(merged, null, 2) + "\n", {
        durable: false
      });
      return "written";
    }
  }
  return "unchanged";
}

function npmInstall(workspaceRoot: string): ReturnType<typeof runCommand> {
  return runCommand("npm", ["install", "--no-audit", "--no-fund"], workspaceRoot, 300_000, {
    npm_config_fund: "false",
    npm_config_audit: "false",
    npm_config_save_exact: "true"
  });
}

export async function bootstrapNodeStack(
  workspaceRoot: string,
  stackId: StackId,
  options: { force?: boolean } = {}
): Promise<BootstrapStackResult> {
  const manifest = getNodeStackManifest(stackId);
  if (!manifest) {
    return {
      ok: false,
      stack: stackId,
      family: "node",
      action: "bootstrap",
      message: "",
      error: `Unknown Node stack "${stackId}".`
    };
  }

  const hasModules = existsSync(path.join(workspaceRoot, "node_modules"));
  const hasPkg = existsSync(path.join(workspaceRoot, "package.json"));
  if (hasPkg && hasModules && !options.force) {
    return {
      ok: true,
      stack: stackId,
      family: "node",
      action: "status",
      message: "Node stack already bootstrapped (node_modules present)."
    };
  }

  const projectName = sanitizeProjectName(path.basename(workspaceRoot));
  const filesWritten: string[] = [];

  const manifestWrite = await writeNodePackageJson(workspaceRoot, projectName, manifest, hasPkg);
  if (manifestWrite === "unreadable") {
    return {
      ok: false,
      stack: stackId,
      family: "node",
      action: "bootstrap",
      message: "",
      error:
        "package.json exists but is not a valid JSON object, so bootstrap left it untouched. " +
        "Fix or remove it, then call bootstrap again."
    };
  }
  if (manifestWrite === "written") filesWritten.push("package.json");

  filesWritten.push(...(await writeScaffoldFiles(workspaceRoot, manifest.files(projectName))));

  const install = await npmInstall(workspaceRoot);
  if (!install || install.code !== 0) {
    return {
      ok: false,
      stack: stackId,
      family: "node",
      action: "bootstrap",
      message: install ? tailOutput(install.stdout, install.stderr) : "npm install timed out.",
      filesWritten,
      installed: false,
      error: "npm install failed."
    };
  }

  await syncProjectMap(workspaceRoot);

  return {
    ok: existsSync(path.join(workspaceRoot, "node_modules")),
    stack: stackId,
    family: "node",
    action: "bootstrap",
    message: `${manifest.label} bootstrapped.\n${tailOutput(install.stdout, install.stderr)}`,
    filesWritten,
    installed: true
  };
}

async function syncProjectMap(workspaceRoot: string): Promise<void> {
  try {
    const map = loadProjectMap(workspaceRoot);
    if (map) {
      await saveProjectMap(workspaceRoot, await syncProjectMapFromDisk(workspaceRoot, map));
    }
  } catch (error) {
    noteSuppressedError("executor-node.syncProjectMap", error);
  }
}

export function detectNodeStackFromDisk(workspaceRoot: string): StackId {
  const deps = readPackageJsonShape(workspaceRoot)?.dependencies;
  if (deps?.next) {
    if (deps["iron-session"]) return "next-fullstack";
    if (deps["@prisma/client"]) return "next-prisma";
    return "next-app";
  }
  if (deps?.vite) return "vite-react";
  return "next-app";
}

export function nodeStackFromId(stackId: StackId): boolean {
  return stackFamily(stackId) === "node";
}
