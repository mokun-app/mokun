/**
 * Locating skills inside a dropped/downloaded package and unpacking archives.
 *
 * A package may hold one skill (`SKILL.md` at the root or one folder down) or
 * many (a Claude plugin: `skills/a/SKILL.md`, `skills/b/SKILL.md`). Every
 * directory that contains a `SKILL.md` is a skill root; the search does not
 * descend into a root (its subfolders are that skill's assets) and never
 * follows directory symlinks.
 */

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

const execFileAsync = promisify(execFile);

/**
 * Plugin layout is `<archive>/<wrapper>/skills/<name>/SKILL.md` — depth 3.
 * @provenance cap
 */
const DEFAULT_MAX_ROOT_DEPTH = 4;
const SKIP_DIRS = new Set(["node_modules", "__MACOSX", "__pycache__"]);

/** Name prefix of the directories an install swaps through; no walk treats them as skills. */
export const INSTALL_STAGING_PREFIX = ".mokun-install-";

/**
 * All skill roots inside `searchDir`, shallowest first, alphabetical within a
 * level. `searchDir` itself is the only root when it holds a `SKILL.md`.
 */
export function findSkillRoots(searchDir: string, maxDepth = DEFAULT_MAX_ROOT_DEPTH): string[] {
  if (existsSync(path.join(searchDir, "SKILL.md"))) return [searchDir];
  try {
    readdirSync(searchDir);
  } catch {
    throw new Error(`Cannot read skill package directory: ${searchDir}`);
  }
  const roots: string[] = [];
  let level = [searchDir];
  for (let depth = 1; depth <= maxDepth && level.length > 0; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      for (const child of childDirectories(dir)) {
        if (existsSync(path.join(child, "SKILL.md"))) roots.push(child);
        else next.push(child);
      }
    }
    level = next;
  }
  return roots;
}

function childDirectories(dir: string): string[] {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("skill-package-source.childDirectories", error, "probe");
    return []; // unreadable subfolder: not a skill root
  }
  return entries
    .filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name)
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => path.join(dir, name));
}

/** The first (shallowest) skill root; throws when the package has none. */
export function findSkillRoot(searchDir: string): string {
  const [first] = findSkillRoots(searchDir);
  if (!first) throw new Error("No SKILL.md found in skill package");
  return first;
}

export interface ArchiveExtractor {
  command: string;
  args: (archivePath: string, destDir: string) => string[];
}

const UNZIP: ArchiveExtractor = {
  command: "unzip",
  args: (archivePath, destDir) => ["-oq", archivePath, "-d", destDir]
};

/**
 * bsdtar reads zip too and ships with macOS and Windows 10+
 * (`C:\Windows\System32\tar.exe`); stock Windows has no `unzip`. By default it
 * refuses `..` entries and extraction through symlinks.
 */
const BSDTAR: ArchiveExtractor = {
  command: "tar",
  args: (archivePath, destDir) => ["-xf", archivePath, "-C", destDir]
};

export function archiveExtractorsFor(
  platform: NodeJS.Platform = process.platform
): ArchiveExtractor[] {
  return platform === "win32" ? [BSDTAR, UNZIP] : [UNZIP, BSDTAR];
}

const EXTRACT_TIMEOUT_MS = 120_000;

/**
 * Extract a .zip/.skill archive with the first extractor that works (no shell).
 * A missing binary or a failed run falls through to the next one; the error
 * names every attempt.
 */
export async function extractSkillArchive(
  archivePath: string,
  destDir: string,
  extractors: readonly ArchiveExtractor[] = archiveExtractorsFor()
): Promise<void> {
  const failures: string[] = [];
  for (const extractor of extractors) {
    rmSync(destDir, { recursive: true, force: true });
    mkdirSync(destDir, { recursive: true });
    try {
      await execFileAsync(extractor.command, extractor.args(archivePath, destDir), {
        timeout: EXTRACT_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024
      });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      const message = code === "ENOENT" ? "not installed" : unknownErrorMessage(error);
      failures.push(`${extractor.command}: ${message}`);
    }
  }
  throw new Error(
    `Failed to extract archive (${path.basename(archivePath)}): ${failures.join("; ") || "no extractor available"}`
  );
}
