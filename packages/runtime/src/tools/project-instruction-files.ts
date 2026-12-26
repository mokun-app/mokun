/**
 * Which instruction files a workspace has: the basenames and root-only paths,
 * the nested and rule-directory inventory, and the nearest file for a path.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Same-directory precedence. AGENTS.md is the open convention; others are aliases. */
export const INSTRUCTION_BASENAMES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "CLAUDE.local.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
  ".windsurfrules",
  ".clinerules",
  "mokun.md"
] as const;

/** Root-only paths (not walked as nested basenames). */
export const ROOT_ONLY_INSTRUCTION_REL_PATHS = [
  path.join(".github", "copilot-instructions.md"),
  path.join(".claude", "CLAUDE.md")
] as const;

const NESTED_SCAN_DEPTH = 4; // @provenance cap
const MAX_NESTED_LISTED = 24; // @provenance cap
const SKIP_DIRS = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  "out",
  ".next",
  "vendor",
  "target",
  ".venv",
  "venv"
]);

function isInstructionFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch (error) {
    noteSuppressedError("project-instruction-files.isInstructionFile", error, "probe");
    return false;
  }
}

function instructionFilesInDir(dir: string): string[] {
  const found: string[] = [];
  for (const name of INSTRUCTION_BASENAMES) {
    if (isInstructionFile(path.join(dir, name))) found.push(name);
  }
  return found;
}

const MAX_HARNESS_RULES_LISTED = 24; // @provenance cap

function listRuleDirFiles(root: string, relDir: string, extensions: readonly string[]): string[] {
  const dir = path.join(root, relDir);
  if (!existsSync(dir)) return [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("project-instruction-files.listRuleDirFiles", error, "probe");
    return [];
  }
  const want = new Set(extensions.map((ext) => ext.toLowerCase()));
  return entries
    .filter((entry) => {
      if (!entry.isFile()) return false;
      const ext = path.extname(entry.name).toLowerCase();
      return want.has(ext);
    })
    .map((entry) => path.join(relDir, entry.name))
    .sort();
}

/** Folders whose files other coding tools load as rules; Mokun lists them with the project's instructions. */
export const HARNESS_RULE_DIRS: ReadonlyArray<{ dir: string; extensions: readonly string[] }> = [
  { dir: ".cursor/rules", extensions: [".mdc"] },
  { dir: ".clinerules", extensions: [".md"] },
  { dir: ".github/instructions", extensions: [".md"] }
];

export function findHarnessRuleFiles(root: string): string[] {
  return HARNESS_RULE_DIRS.flatMap(({ dir, extensions }) =>
    listRuleDirFiles(root, path.join(...dir.split("/")), extensions)
  ).slice(0, MAX_HARNESS_RULES_LISTED);
}

export function findNestedAgentFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > NESTED_SCAN_DEPTH || found.length >= MAX_NESTED_LISTED) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("project-instruction-files.walk", error, "probe");
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_NESTED_LISTED) return;
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const sub = path.join(dir, entry.name);
      for (const name of instructionFilesInDir(sub)) {
        if (found.length >= MAX_NESTED_LISTED) return;
        found.push(path.relative(root, path.join(sub, name)));
      }
      walk(sub, depth + 1);
    }
  };
  walk(root, 1);
  return found.sort();
}

export function resolveProjectFile(workspaceRoot: string): string | undefined {
  for (const candidate of INSTRUCTION_BASENAMES) {
    const filePath = path.join(workspaceRoot, candidate);
    if (isInstructionFile(filePath)) return filePath;
  }
  for (const rel of ROOT_ONLY_INSTRUCTION_REL_PATHS) {
    const filePath = path.join(workspaceRoot, rel);
    if (isInstructionFile(filePath)) return filePath;
  }
  return undefined;
}

export function workspaceRootResolved(workspaceRoot: string): string {
  return path.resolve(workspaceRoot);
}

/**
 * Closest instruction file below the workspace root for a touched path.
 * Root files stay on the Epoch baseline — this returns only subtree files.
 * Same-directory order matches INSTRUCTION_BASENAMES (AGENTS.md beats CLAUDE.md).
 */
export function resolveNearestInstructionFile(
  workspaceRoot: string,
  relPath: string
): string | undefined {
  const root = workspaceRootResolved(workspaceRoot);
  const trimmed = relPath.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed === "." || trimmed === "/") return undefined;
  const abs = path.resolve(root, trimmed);
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined;

  let dir = abs;
  try {
    if (statSync(abs).isFile()) dir = path.dirname(abs);
  } catch {
    dir = path.dirname(abs);
  }

  while (dir.startsWith(root) && dir !== root) {
    for (const name of INSTRUCTION_BASENAMES) {
      const candidate = path.join(dir, name);
      if (isInstructionFile(candidate)) return path.relative(root, candidate);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}
