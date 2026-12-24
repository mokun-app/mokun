/**
 * Folder listings with metadata for `workspace_ls` / `workspace_glob`:
 * size, mtime and kind per entry,
 * sort (name / mtime / size), simple filters (`modified_after`, `kind`) and
 * offset pagination instead of a hard cap. Only used when a caller asks for
 * any of these — the plain listing stays byte-identical for code mode.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { ListingEntry } from "../tool-result/tool-result-envelope.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type ListingSort = "name" | "mtime" | "size";

export const FILE_KINDS = [
  "folder",
  "pdf",
  "word",
  "spreadsheet",
  "presentation",
  "image",
  "email",
  "audio",
  "video",
  "archive",
  "code",
  "text",
  "other"
] as const;
export type FileKind = (typeof FILE_KINDS)[number];

const KIND_BY_EXT: Record<string, FileKind> = {};
const register = (kind: FileKind, exts: string) => {
  for (const ext of exts.split(" ")) KIND_BY_EXT[ext] = kind;
};
register("pdf", "pdf");
register("word", "doc docx dotx rtf rtfd odt pages wordml");
register("spreadsheet", "xls xlsx xlsm xltx ods numbers csv tsv");
register("presentation", "ppt pptx potx odp key");
register("image", "png jpg jpeg gif webp tif tiff bmp heic heif svg");
register("email", "eml emlx mbox msg");
register("audio", "mp3 m4a wav aac flac ogg aiff");
register("video", "mp4 mov m4v avi mkv webm");
register("archive", "zip 7z rar tar gz tgz bz2 xz");
register(
  "code",
  "ts tsx js jsx mjs cjs py rb go rs java kt swift c h cpp hpp cs php sh zsh bash sql css scss html htm vue svelte"
);
register("text", "md markdown txt text log json jsonl yaml yml toml ini xml");

export function fileKind(name: string, isDir: boolean): FileKind {
  if (isDir) return "folder";
  return KIND_BY_EXT[path.extname(name).slice(1).toLowerCase()] ?? "other";
}

export interface ListingQuery {
  details?: boolean;
  sort?: ListingSort;
  descending?: boolean;
  /** Epoch ms — keep entries modified at or after this. */
  modifiedAfter?: number;
  kind?: FileKind;
  offset?: number;
  limit?: number;
}

export interface DescribedEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
  kind: FileKind;
}

/** Stat the given relative paths under `root` (missing ones are dropped). */
export async function describePaths(root: string, relPaths: string[]): Promise<DescribedEntry[]> {
  const out: DescribedEntry[] = [];
  for (const relPath of relPaths) {
    try {
      const info = await stat(path.join(root, relPath));
      const isDir = info.isDirectory();
      out.push({
        name: path.basename(relPath),
        relPath,
        isDir,
        size: isDir ? 0 : info.size,
        mtimeMs: info.mtimeMs,
        kind: fileKind(relPath, isDir)
      });
    } catch (error) {
      noteSuppressedError("workspace-listing.describePaths", error, "probe");
      // Vanished between listing and stat — it is simply not listed.
      continue;
    }
  }
  return out;
}

export async function describeDirectory(absDir: string): Promise<DescribedEntry[]> {
  return describePaths(absDir, await readdir(absDir));
}

/** Filter, sort and page described entries. */
export function applyListingQuery(
  entries: DescribedEntry[],
  query: ListingQuery
): { entries: DescribedEntry[]; total: number; truncated: boolean; nextOffset?: number } {
  let list = entries;
  if (query.kind) list = list.filter((entry) => entry.kind === query.kind);
  if (query.modifiedAfter !== undefined) {
    list = list.filter((entry) => entry.mtimeMs >= query.modifiedAfter!);
  }
  const sort = query.sort ?? "name";
  // Newest / largest first by default; names ascending.
  const direction = (query.descending ?? sort !== "name") ? -1 : 1;
  list = [...list].sort((a, b) => {
    const delta =
      sort === "mtime"
        ? a.mtimeMs - b.mtimeMs
        : sort === "size"
          ? a.size - b.size
          : a.name.localeCompare(b.name);
    return (
      (delta || a.name.localeCompare(b.name) || a.relPath.localeCompare(b.relPath)) *
      (delta ? direction : 1)
    );
  });
  const offset = Math.max(0, Math.floor(query.offset ?? 0));
  const limit = Math.max(1, Math.min(1000, Math.floor(query.limit ?? 200)));
  const page = list.slice(offset, offset + limit);
  const truncated = offset + page.length < list.length;
  return {
    entries: page,
    total: list.length,
    truncated,
    ...(truncated ? { nextOffset: offset + page.length } : {})
  };
}

export function toListingEntry(
  entry: DescribedEntry,
  displayPath: string,
  details: boolean
): ListingEntry {
  return {
    name: entry.isDir ? `${entry.name}/` : entry.name,
    path: displayPath,
    ...(details
      ? {
          type: entry.isDir ? ("dir" as const) : ("file" as const),
          kind: entry.kind,
          ...(entry.isDir ? {} : { size: entry.size }),
          modified: new Date(entry.mtimeMs).toISOString().slice(0, 19) + "Z"
        }
      : {})
  };
}

/** Parse model args into a ListingQuery; null when no listing option was used. */
export function parseListingArgs(args: Record<string, unknown>): ListingQuery | null {
  const sort =
    args.sort === "mtime" || args.sort === "size" || args.sort === "name" ? args.sort : undefined;
  const kind =
    typeof args.kind === "string" && (FILE_KINDS as readonly string[]).includes(args.kind)
      ? (args.kind as FileKind)
      : undefined;
  const modifiedAfterRaw =
    typeof args.modified_after === "string" ? Date.parse(args.modified_after) : NaN;
  const query: ListingQuery = {
    ...(args.details === true ? { details: true } : {}),
    ...(sort ? { sort } : {}),
    ...(args.order === "asc"
      ? { descending: false }
      : args.order === "desc"
        ? { descending: true }
        : {}),
    ...(Number.isFinite(modifiedAfterRaw) ? { modifiedAfter: modifiedAfterRaw } : {}),
    ...(kind ? { kind } : {}),
    ...(typeof args.offset === "number" ? { offset: args.offset } : {}),
    ...(typeof args.limit === "number" ? { limit: args.limit } : {})
  };
  return Object.keys(query).length > 0 ? query : null;
}
