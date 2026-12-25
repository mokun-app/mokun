import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { validateSandbox } from "../../workspace/guards.js";
import {
  normalizeRelPath,
  resolveCandidateScanPaths,
  type CandidateScanPaths
} from "../../workspace/workspace-scan-utils.js";
import { analyzePythonConsistency } from "./python-consistency.js";
import { analyzeRustConsistency } from "./rust-consistency.js";
import { analyzeGoConsistency, parseGoModulePath } from "./go-consistency.js";
import { analyzeSwiftConsistency, parseSwiftPackageTargets } from "./swift-consistency.js";
import type { EcosystemConsistencyFinding, EcosystemConsistencyOptions } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const ECOSYSTEM_CODE_FILE_RE = /\.(?:py|rs|go|swift)$/i;

async function readTextFile(workspaceRoot: string, rel: string): Promise<string | null> {
  try {
    const abs = validateSandbox(workspaceRoot, rel);
    const s = await stat(abs);
    if (!s.isFile()) return null;
    return await readFile(abs, "utf8");
  } catch (error) {
    noteSuppressedError("ecosystem-consistency.readTextFile", error, "probe");
    return null;
  }
}

/** Run lightweight consistency checks for Python, Rust, Go, and Swift sources. */
export async function runEcosystemConsistencyChecks(
  options: EcosystemConsistencyOptions
): Promise<EcosystemConsistencyFinding[]> {
  const relPaths = options.relPaths
    .map(normalizeRelPath)
    .filter((rel) => ECOSYSTEM_CODE_FILE_RE.test(rel));
  if (relPaths.length === 0) return [];

  // Seed with the scan set for unit-style prefix checks; analyzers also
  // fall back to disk under workspaceRoot so unchanged import targets resolve.
  const existingPaths = new Set(relPaths);
  const findings: EcosystemConsistencyFinding[] = [];
  const workspaceRoot = options.workspaceRoot;

  let goModulePath: string | null = null;
  const goModPath = path.join(workspaceRoot, "go.mod");
  if (existsSync(goModPath)) {
    try {
      goModulePath = parseGoModulePath(await readFile(goModPath, "utf8"));
    } catch {
      goModulePath = null;
    }
  }

  let swiftTargets = new Set<string>();
  const packageSwiftPath = path.join(workspaceRoot, "Package.swift");
  if (existsSync(packageSwiftPath)) {
    try {
      swiftTargets = parseSwiftPackageTargets(await readFile(packageSwiftPath, "utf8"));
    } catch {
      swiftTargets = new Set();
    }
  }

  const contents = new Map<string, string>();
  for (const rel of relPaths) {
    const abs = path.join(workspaceRoot, rel);
    if (!existsSync(abs)) {
      // Deleted / never-created paths in a change set are not read errors.
      continue;
    }
    const text = await readTextFile(workspaceRoot, rel);
    if (text === null) {
      findings.push({
        severity: "warning",
        file: rel,
        message: "File exists but could not be read (permissions or not a regular file)."
      });
      continue;
    }
    contents.set(rel, text);
  }

  for (const [rel, content] of contents) {
    if (/\.py$/i.test(rel)) {
      findings.push(...analyzePythonConsistency(rel, content, existingPaths, workspaceRoot));
    }
    if (/\.rs$/i.test(rel)) {
      findings.push(...analyzeRustConsistency(rel, content, existingPaths, workspaceRoot));
    }
    if (/\.go$/i.test(rel)) {
      findings.push(
        ...analyzeGoConsistency(rel, content, goModulePath, existingPaths, workspaceRoot)
      );
    }
    if (/\.swift$/i.test(rel)) {
      findings.push(...analyzeSwiftConsistency(rel, content, swiftTargets, existingPaths));
    }
  }

  return findings;
}

export async function resolveEcosystemConsistencyPaths(
  workspaceRoot: string,
  requested: string[] | undefined,
  maxFiles: number
): Promise<CandidateScanPaths> {
  return resolveCandidateScanPaths({
    workspaceRoot,
    ...(requested && requested.length > 0 ? { requestedPaths: requested } : {}),
    filePattern: ECOSYSTEM_CODE_FILE_RE,
    maxFiles,
    fallbackLimit: Math.min(maxFiles, 80)
  });
}

export { analyzePythonConsistency } from "./python-consistency.js";
export { analyzeRustConsistency } from "./rust-consistency.js";
export { analyzeGoConsistency, parseGoModulePath } from "./go-consistency.js";
export { analyzeSwiftConsistency, parseSwiftPackageTargets } from "./swift-consistency.js";
