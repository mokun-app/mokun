/**
 * Reading what the user picked: one or several .zip files, .json / .html files or
 * folders become a flat list of named files. Nothing is parsed here; adapters
 * ask for the files whose names they know.
 */
import fs from "node:fs";
import path from "node:path";

import { openZipEntries } from "../backup/zip-archive.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface ImportFile {
  /** Path inside its archive or folder, lower-cased, `/`-separated. */
  name: string;
  /** Final path segment, lower-cased. */
  base: string;
  /** Decoded text; a file that cannot be read yields "". */
  text(): string;
}

/** Largest single text file read into memory; an archive around it may be larger. @provenance cap */
const MAX_FILE_BYTES = 400 * 1024 * 1024;
/** Most files taken from one archive or folder. @provenance cap */
const MAX_FILES_PER_SOURCE = 5_000;
/** Folder levels walked below the picked one. @provenance cap */
const MAX_FOLDER_DEPTH = 3;

const TEXT_EXTENSIONS = new Set([".json", ".md", ".txt", ".html"]);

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

/** The text files of one picked path, and how many were left unread (too large, or past the cap). */
interface SourceFiles {
  files: ImportFile[];
  unreadable: number;
}

function readZip(source: string): SourceFiles {
  const texts = openZipEntries(source).filter((entry) => isTextName(entry.name));
  const readable = texts.filter((entry) => entry.size <= MAX_FILE_BYTES);
  return {
    files: readable
      .slice(0, MAX_FILES_PER_SOURCE)
      .map((entry) => fileOf(entry.name, () => entry.read().toString("utf8"))),
    unreadable: texts.length - Math.min(readable.length, MAX_FILES_PER_SOURCE)
  };
}

function readFolder(root: string, relative: string, depth: number, out: SourceFiles): void {
  const dir = path.join(root, relative);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (depth < MAX_FOLDER_DEPTH) readFolder(root, rel, depth + 1, out);
    } else if (entry.isFile() && isTextName(entry.name)) {
      const full = path.join(root, rel);
      const atCap = out.files.length >= MAX_FILES_PER_SOURCE;
      if (atCap || fs.statSync(full).size > MAX_FILE_BYTES) out.unreadable++;
      else out.files.push(fileOf(rel, () => fs.readFileSync(full, "utf8")));
    }
  }
}

/** The files of one picked path; throws when the path is not readable at all. */
export function readImportPath(source: string): SourceFiles {
  const stat = fs.statSync(source);
  if (stat.isDirectory()) {
    const out: SourceFiles = { files: [], unreadable: 0 };
    readFolder(source, "", 0, out);
    return out;
  }
  if (!stat.isFile()) throw new Error("not a readable file");
  if (path.extname(source).toLowerCase() === ".zip") return readZip(source);
  if (stat.size > MAX_FILE_BYTES) throw new Error("not a readable file");
  const file = fileOf(path.basename(source), () => fs.readFileSync(source, "utf8"));
  return { files: [file], unreadable: 0 };
}

/** Every picked path merged into one list; an unreadable path or file is counted, not fatal. */
export function readImportPaths(paths: readonly string[]): SourceFiles {
  const files: ImportFile[] = [];
  let unreadable = 0;
  for (const source of paths) {
    try {
      const read = readImportPath(source);
      files.push(...read.files);
      unreadable += read.unreadable;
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
