/** Which files of a workspace the symbol index reads. */

import path from "node:path";

import { DEFAULT_SCAN_IGNORED_DIRS } from "../workspace/workspace-scan-utils.js";
import { isSupportedSymbolExtension } from "./language-parser.js";

/** Build output and scratch directories: only the workspace's own top level, since `src/build/` is source. */
const TOP_LEVEL_EXCLUDED_DIRS = new Set([
  "out",
  "dist",
  "build",
  "target",
  "bin",
  "obj",
  "coverage",
  "tmp",
  "temp",
  "vendor",
  "generated",
  "artifacts"
]);

/** Dependency, VCS and tool-state directories hold no project source at any depth. */
export const EXCLUDED_DIRS_AT_ANY_DEPTH = new Set([
  ...[...DEFAULT_SCAN_IGNORED_DIRS].filter((name) => !TOP_LEVEL_EXCLUDED_DIRS.has(name)),
  "__pycache__",
  "venv"
]);

const EXCLUDED_FILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "composer.lock",
  "Gemfile.lock",
  "Cargo.lock",
  "go.sum"
]);

export function shouldIndexFile(relPath: string): boolean {
  const parts = relPath.split(path.sep);
  for (const [index, part] of parts.entries()) {
    if (EXCLUDED_DIRS_AT_ANY_DEPTH.has(part)) return false;
    const isDirectory = index < parts.length - 1;
    if (isDirectory && index === 0 && TOP_LEVEL_EXCLUDED_DIRS.has(part)) return false;
    if (part.startsWith(".")) return false;
  }
  const fileName = path.basename(relPath);
  if (EXCLUDED_FILES.has(fileName)) return false;
  const ext = path.extname(relPath).toLowerCase().slice(1);
  return isSupportedSymbolExtension(ext);
}
