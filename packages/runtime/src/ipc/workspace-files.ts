/**
 * Workspace file listing and reading for GUI clients (file tree / read).
 *
 * Read-only views over the workspace root: listings are depth-limited pages
 * with a truncation flag (the client descends via `path`), reads are
 * byte-capped UTF-8 text with binary refusal (or, on request, base64 bytes
 * for previews). Every path resolves through
 * the shared containment check — escapes, symlinks included, fail closed. Dot-directories are
 * omitted unless requested; `.git` internals never list (the git panel owns
 * that surface).
 */

import fs from "node:fs";
import path from "node:path";
import { MAX_READ_MAX_BYTES } from "./browser.js";
import {
  isRealPathInsideWorkspace,
  resolveContainedWorkspacePath
} from "./workspace-contained-path.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Hard cap per listing page; beyond it the client descends by subdirectory. */
export const MAX_LIST_ENTRIES = 2000; // @provenance cap
/** Default read cap for a caller that names none (`maxBytes` is clamped to {@link MAX_READ_MAX_BYTES}). */
export const DEFAULT_READ_MAX_BYTES = 256 * 1024; // @provenance cap
export const DEFAULT_LIST_DEPTH = 3; // @provenance design
export const MAX_LIST_DEPTH = 8; // @provenance cap

export interface WorkspaceFileEntry {
  /** Workspace-relative POSIX path. */
  path: string;
  name: string;
  isDirectory: boolean;
  size: number;
  modifiedAtMs: number;
}

export type ListWorkspaceFilesResult =
  | {
      success: true;
      root: string;
      entries: WorkspaceFileEntry[];
      truncated: boolean;
    }
  | { success: false; error: string };

export type ReadWorkspaceFileResult =
  | {
      success: true;
      path: string;
      content: string;
      sizeBytes: number;
      modifiedAtMs: number;
      truncated: false;
    }
  | {
      success: true;
      path: string;
      contentBase64: string;
      mimeType: string;
      sizeBytes: number;
      modifiedAtMs: number;
      truncated: false;
    }
  | {
      success: false;
      error: string;
      reason?: ReadWorkspaceFileRefusal;
      sizeBytes?: number;
      /** Of a file that exists but is too large or no text: a viewer re-reads when it moves. */
      modifiedAtMs?: number;
    };

/** The refusals a client treats differently; it branches on these, never on the `error` text. */
export type ReadWorkspaceFileRefusal = "file_not_found" | "not_text_file";

export type ReadWorkspaceFileEncoding = "utf8" | "base64";

const PREVIEW_MIME_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf"
};

/** MIME type for a byte-preview read; octet-stream when the kind is unknown. */
export function previewMimeType(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return PREVIEW_MIME_TYPES[ext] ?? "application/octet-stream";
}

export interface ListWorkspaceFilesOptions {
  path?: string;
  depth?: number;
  includeHidden?: boolean;
}

function clampDepth(depth: unknown): number {
  if (typeof depth !== "number" || !Number.isInteger(depth)) return DEFAULT_LIST_DEPTH;
  return Math.min(Math.max(depth, 1), MAX_LIST_DEPTH);
}

function toPosix(rel: string): string {
  return rel.replace(/\\/g, "/");
}

function compareEntries(a: WorkspaceFileEntry, b: WorkspaceFileEntry): number {
  if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
  // Full-path comparison keeps parents before children; case-insensitive
  // with a codepoint tiebreak for determinism across locales.
  const lowerA = a.path.toLowerCase();
  const lowerB = b.path.toLowerCase();
  if (lowerA < lowerB) return -1;
  if (lowerA > lowerB) return 1;
  return a.path < b.path ? -1 : 1;
}

export function listWorkspaceFiles(
  workspaceRoot: string,
  options: ListWorkspaceFilesOptions = {}
): ListWorkspaceFilesResult {
  const relDir = typeof options.path === "string" ? options.path : "";
  const resolved = resolveContainedWorkspacePath(workspaceRoot, relDir === "" ? "." : relDir);
  if ("error" in resolved) return { success: false, error: resolved.error };
  const depth = clampDepth(options.depth);
  const includeHidden = options.includeHidden === true;

  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(resolved.abs);
  } catch {
    return { success: false, error: `Not a directory: ${relDir || "."}` };
  }
  if (!rootStat.isDirectory()) {
    return { success: false, error: `Not a directory: ${relDir || "."}` };
  }

  const entries: WorkspaceFileEntry[] = [];
  let truncated = false;
  let unreadable = false;
  const baseRel = resolved.rel === "." || resolved.rel === "" ? "" : toPosix(resolved.rel);

  const walk = (absoluteDir: string, relDirPath: string, remainingDepth: number): void => {
    if (truncated || remainingDepth < 1) return;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(absoluteDir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("workspace-files.walk", error, "probe");
      // Only the asked folder: one closed folder below it must not hide its neighbors.
      unreadable ||= absoluteDir === resolved.abs;
      return;
    }
    for (const dirent of dirents) {
      if (truncated) return;
      if (dirent.name === ".git") continue;
      if (!includeHidden && dirent.name.startsWith(".")) continue;
      const absolute = path.join(absoluteDir, dirent.name);
      const rel = relDirPath ? `${relDirPath}/${dirent.name}` : dirent.name;
      if (dirent.isSymbolicLink() && !isRealPathInsideWorkspace(workspaceRoot, absolute)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(absolute);
      } catch (error) {
        noteSuppressedError("workspace-files.walk-2", error, "probe");
        continue;
      }
      const isDirectory = stat.isDirectory();
      entries.push({
        path: rel,
        name: dirent.name,
        isDirectory,
        size: isDirectory ? 0 : stat.size,
        modifiedAtMs: stat.mtimeMs
      });
      if (entries.length >= MAX_LIST_ENTRIES) {
        truncated = true;
        return;
      }
      if (isDirectory) walk(absolute, rel, remainingDepth - 1);
    }
  };

  walk(resolved.abs, baseRel, depth);
  if (unreadable) return { success: false, error: `Cannot read folder: ${relDir || "."}` };
  entries.sort(compareEntries);
  return { success: true, root: baseRel, entries, truncated };
}

export function readWorkspaceFile(
  workspaceRoot: string,
  filePath: string,
  maxBytes?: number,
  encoding: ReadWorkspaceFileEncoding = "utf8"
): ReadWorkspaceFileResult {
  const resolved = resolveContainedWorkspacePath(workspaceRoot, filePath);
  if ("error" in resolved) return { success: false, error: resolved.error };
  const cap =
    typeof maxBytes === "number" && Number.isInteger(maxBytes) && maxBytes > 0
      ? Math.min(maxBytes, MAX_READ_MAX_BYTES)
      : DEFAULT_READ_MAX_BYTES;

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved.abs);
  } catch {
    return { success: false, error: `File not found: ${resolved.rel}`, reason: "file_not_found" };
  }
  if (!stat.isFile()) return { success: false, error: `Not a file: ${resolved.rel}` };
  if (stat.size > cap) {
    const mb = (stat.size / (1024 * 1024)).toFixed(1);
    return {
      success: false,
      error: `File too large (${mb}MB)`,
      sizeBytes: stat.size,
      modifiedAtMs: stat.mtimeMs
    };
  }

  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(resolved.abs);
  } catch {
    return { success: false, error: `Could not read file: ${resolved.rel}` };
  }
  if (encoding === "base64") {
    return {
      success: true,
      path: toPosix(resolved.rel),
      contentBase64: buffer.toString("base64"),
      mimeType: previewMimeType(resolved.rel),
      sizeBytes: stat.size,
      modifiedAtMs: stat.mtimeMs,
      truncated: false
    };
  }
  // Null-byte probe over the head: binary content is refused, not decoded.
  const probe = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (probe.includes(0)) {
    return {
      success: false,
      error: `Not a text file: ${resolved.rel}`,
      reason: "not_text_file",
      sizeBytes: stat.size,
      modifiedAtMs: stat.mtimeMs
    };
  }
  return {
    success: true,
    path: toPosix(resolved.rel),
    content: buffer.toString("utf8"),
    sizeBytes: stat.size,
    modifiedAtMs: stat.mtimeMs,
    truncated: false
  };
}
