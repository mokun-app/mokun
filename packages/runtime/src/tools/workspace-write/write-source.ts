/**
 * The text of a file a write call copies, read the way the handlers read it:
 * through the read grants, as text, within the copy cap.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { decodeTextFile } from "../../utils/text-file-codec.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { toWorkspaceRelativePath } from "../../workspace/workspace-path-resolve.js";
import { resolveGrantedReadPath } from "../sandbox-roots.js";
import type { WriteSite } from "./write-site.js";

/**
 * Largest source a single copy appends; a larger file is not read.
 * @provenance cap
 */
export const APPEND_FROM_MAX_BYTES = 512 * 1024;
/** Files of a moved folder whose text is read, and their bytes together. @provenance cap */
const MOVED_FOLDER_MAX_FILES = 256;
const MOVED_FOLDER_MAX_BYTES = 4 * 1024 * 1024; // @provenance cap

export interface CopiedFile {
  /** Below the named source: empty for a single file. */
  below: string;
  /** Undefined for a file that is binary or too large to read. */
  text: string | undefined;
}

function textOf(abs: string, size: number): string | undefined {
  if (size > APPEND_FROM_MAX_BYTES) return undefined;
  const decoded = decodeTextFile(readFileSync(abs));
  return decoded.ok ? decoded.text : undefined;
}

function folderFiles(abs: string): CopiedFile[] {
  const files: CopiedFile[] = [];
  let bytes = 0;
  const entries = readdirSync(abs, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (files.length >= MOVED_FOLDER_MAX_FILES) break;
    const file = path.join(entry.parentPath, entry.name);
    const { size } = statSync(file);
    bytes += Math.min(size, APPEND_FROM_MAX_BYTES);
    files.push({
      below: path.relative(abs, file).split(path.sep).join("/"),
      text: bytes <= MOVED_FOLDER_MAX_BYTES ? textOf(file, size) : undefined
    });
  }
  return files;
}

/** What earlier calls of the batch put at `from`, or below it, follows the text on disk. */
function withPending(files: CopiedFile[], from: string, site: WriteSite): CopiedFile[] {
  if (!site.pending?.size) return files;
  const base = toWorkspaceRelativePath(from, site.workspaceRoot);
  const merged = new Map(files.map((file) => [file.below, file.text]));
  for (const [written, text] of site.pending) {
    if (written !== base && !written.startsWith(`${base}/`)) continue;
    const below = written.slice(base.length + 1);
    const before = merged.get(below);
    merged.set(below, before === undefined ? text : `${before}\n${text}`);
  }
  return [...merged].map(([below, text]) => ({ below, text }));
}

function filesOnDisk(from: string, site: WriteSite): CopiedFile[] {
  try {
    const abs = resolveGrantedReadPath(from, {
      workspaceRoot: site.workspaceRoot,
      workingFolder: site.workingFolder ?? null
    });
    const stats = statSync(abs);
    return stats.isDirectory() ? folderFiles(abs) : [{ below: "", text: textOf(abs, stats.size) }];
  } catch (error) {
    noteSuppressedError("write-source.filesOnDisk", error, "probe");
    return [];
  }
}

/** The file, or the files of the folder, that `from` names; empty when there is nothing to read. */
export function readCopySource(from: string, site: WriteSite): CopiedFile[] {
  return withPending(filesOnDisk(from, site), from, site);
}
