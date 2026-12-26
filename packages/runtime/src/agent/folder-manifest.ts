/**
 * Working-folder manifest: the facts a
 * model needs to orient in a user folder — counts by kind, a bounded
 * top-level tree, newest and largest files — from one bounded disk walk.
 * Committed append-only into history by the `mokun/folder` context source,
 * never into the system prompt.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { fileKind, type FileKind } from "../tools/workspace/workspace-listing.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const MANIFEST_MAX_FILES = 5_000; // @provenance cap
const MANIFEST_MAX_DEPTH = 6; // @provenance cap
const TOP_LEVEL_SHOWN = 24; // @provenance cap
const HIGHLIGHTS = 5; // @provenance cap
const SKIPPED_DIRS = new Set([".git", "node_modules", ".mokun"]);

export interface FolderManifestFile {
  path: string;
  bytes: number;
  modified: string;
}

export interface FolderManifestTopEntry {
  name: string;
  kind: FileKind;
  /** Files below a folder entry (walked, bounded). */
  files?: number;
  bytes?: number;
}

export interface FolderManifest {
  totalFiles: number;
  totalBytes: number;
  /** The walk stopped at MANIFEST_MAX_FILES. */
  truncated: boolean;
  byKind: Partial<Record<FileKind, number>>;
  topLevel: FolderManifestTopEntry[];
  topLevelMore: number;
  newest: FolderManifestFile[];
  largest: FolderManifestFile[];
}

function insertTop(
  list: FolderManifestFile[],
  entry: FolderManifestFile,
  by: (e: FolderManifestFile) => number | string
): void {
  list.push(entry);
  list.sort((a, b) => (by(a) < by(b) ? 1 : by(a) > by(b) ? -1 : 0));
  if (list.length > HIGHLIGHTS) list.length = HIGHLIGHTS;
}

/** Counts one walked file into the totals, the ranked lists and its top-level entry. */
async function addManifestFile(
  manifest: FolderManifest,
  topFolders: Map<string, FolderManifestTopEntry>,
  found: {
    root: string;
    abs: string;
    name: string;
    current: { depth: number };
    top: string;
  }
): Promise<void> {
  const { root, abs, name, current, top } = found;
  const info = await stat(abs).catch((error: unknown) => {
    noteSuppressedError("folder-manifest.buildFolderManifest-2", error, "probe");
    return null;
  });
  if (!info) return;
  const kind = fileKind(name, false);
  manifest.totalFiles += 1;
  manifest.totalBytes += info.size;
  manifest.byKind[kind] = (manifest.byKind[kind] ?? 0) + 1;
  const rel = path.relative(root, abs).split(path.sep).join("/");
  const file = {
    path: rel,
    bytes: info.size,
    modified: new Date(info.mtimeMs).toISOString().slice(0, 10)
  };
  insertTop(manifest.newest, file, (e) => e.modified);
  insertTop(manifest.largest, file, (e) => e.bytes);
  if (current.depth === 0) {
    manifest.topLevel.push({ name, kind, bytes: info.size });
  } else {
    const folder = topFolders.get(top);
    if (folder) {
      folder.files = (folder.files ?? 0) + 1;
      folder.bytes = (folder.bytes ?? 0) + info.size;
    }
  }
}

function boundTopLevel(manifest: FolderManifest): void {
  // Folders first (by size), then files; bounded.
  manifest.topLevel.sort((a, b) =>
    a.kind === "folder" && b.kind !== "folder"
      ? -1
      : a.kind !== "folder" && b.kind === "folder"
        ? 1
        : (b.files ?? 0) - (a.files ?? 0) || a.name.localeCompare(b.name)
  );
  manifest.topLevelMore = Math.max(0, manifest.topLevel.length - TOP_LEVEL_SHOWN);
  manifest.topLevel = manifest.topLevel.slice(0, TOP_LEVEL_SHOWN);
}

/** Walk `root` (bounded) and summarize it. */
export async function buildFolderManifest(root: string): Promise<FolderManifest> {
  const manifest: FolderManifest = {
    totalFiles: 0,
    totalBytes: 0,
    truncated: false,
    byKind: {},
    topLevel: [],
    topLevelMore: 0,
    newest: [],
    largest: []
  };
  const topFolders = new Map<string, FolderManifestTopEntry>();
  const queue: Array<{ dir: string; depth: number; top: string | null }> = [
    { dir: root, depth: 0, top: null }
  ];
  while (queue.length > 0) {
    const current = queue.shift()!;
    let entries;
    try {
      entries = await readdir(current.dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("folder-manifest.buildFolderManifest", error, "probe");
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") || SKIPPED_DIRS.has(entry.name)) continue;
      const abs = path.join(current.dir, entry.name);
      const top = current.top ?? entry.name;
      if (entry.isDirectory()) {
        if (current.depth === 0) {
          const folder: FolderManifestTopEntry = {
            name: entry.name,
            kind: "folder",
            files: 0,
            bytes: 0
          };
          topFolders.set(entry.name, folder);
          manifest.topLevel.push(folder);
        }
        if (current.depth < MANIFEST_MAX_DEPTH)
          queue.push({ dir: abs, depth: current.depth + 1, top });
        continue;
      }
      if (!entry.isFile()) continue;
      if (manifest.totalFiles >= MANIFEST_MAX_FILES) {
        manifest.truncated = true;
        queue.length = 0;
        break;
      }
      await addManifestFile(manifest, topFolders, { root, abs, name: entry.name, current, top });
    }
  }
  boundTopLevel(manifest);
  return manifest;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
