/**
 * Reading what the user picked: one or several .zip files, .json files or
 * folders become a flat list of named files. Nothing is parsed here; adapters
 * ask for the files whose names they know.
 */
import fs from "node:fs";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";

import { noteSuppressedError } from "../utils/unknown-error.js";

export interface ImportFile {
  /** Path inside its archive or folder, lower-cased, `/`-separated. */
  name: string;
  /** Final path segment, lower-cased. */
  base: string;
  /** Decoded text; a file that cannot be read yields "". */
  text(): string;
}

/** Largest single file read into memory. @provenance cap */
const MAX_FILE_BYTES = 400 * 1024 * 1024;
/** Most files taken from one archive or folder. @provenance cap */
const MAX_FILES_PER_SOURCE = 5_000;
/** Folder levels walked below the picked one. @provenance cap */
const MAX_FOLDER_DEPTH = 3;

const TEXT_EXTENSIONS = new Set([".json", ".md", ".txt"]);

function isTextName(name: string): boolean {
  return TEXT_EXTENSIONS.has(path.extname(name).toLowerCase());
}

function fileOf(name: string, read: () => string): ImportFile {
  const lower = name.replace(/\\/g, "/").toLowerCase();
  let cached: string | undefined;
  return {
    name: lower,
    base: lower.slice(lower.lastIndexOf("/") + 1),
    text: () => (cached ??= read())
  };
}

function readZip(bytes: Uint8Array): ImportFile[] {
  let seen = 0;
  const entries = unzipSync(bytes, {
    filter: (entry) =>
      !entry.name.endsWith("/") &&
      isTextName(entry.name) &&
      entry.originalSize <= MAX_FILE_BYTES &&
      ++seen <= MAX_FILES_PER_SOURCE
  });
  return Object.entries(entries).map(([name, data]) => fileOf(name, () => strFromU8(data)));
}

function readFolder(root: string, relative: string, depth: number, out: ImportFile[]): void {
  const dir = path.join(root, relative);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= MAX_FILES_PER_SOURCE) return;
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (depth < MAX_FOLDER_DEPTH) readFolder(root, rel, depth + 1, out);
    } else if (entry.isFile() && isTextName(entry.name)) {
      const full = path.join(root, rel);
      if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
      out.push(fileOf(rel, () => fs.readFileSync(full, "utf8")));
    }
  }
}

/** The files of one picked path; throws when the path is not readable at all. */
export function readImportPath(source: string): ImportFile[] {
  const stat = fs.statSync(source);
  if (stat.isDirectory()) {
    const out: ImportFile[] = [];
    readFolder(source, "", 0, out);
    return out;
  }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) throw new Error("not a readable file");
  if (path.extname(source).toLowerCase() === ".zip") {
    return readZip(new Uint8Array(fs.readFileSync(source)));
  }
  return [fileOf(path.basename(source), () => fs.readFileSync(source, "utf8"))];
}

/** Every picked path merged into one list; an unreadable path is counted, not fatal. */
export function readImportPaths(paths: readonly string[]): {
  files: ImportFile[];
  unreadable: number;
} {
  const files: ImportFile[] = [];
  let unreadable = 0;
  for (const source of paths) {
    try {
      files.push(...readImportPath(source));
    } catch (error) {
      noteSuppressedError("import-source.readImportPath", error, "best-effort");
      unreadable++;
    }
  }
  return { files, unreadable };
}

/** Parsed JSON of a file, or undefined when it is not valid JSON. */
export function parseJsonFile(file: ImportFile): unknown {
  try {
    return JSON.parse(file.text());
  } catch (error) {
    noteSuppressedError("import-source.parseJsonFile", error, "probe");
    return undefined;
  }
}
