/**
 * Writing a directory of regular files (and, on request, links) into a zip.
 */
import path from "node:path";
import {
  readdirSync,
  lstatSync,
  readlinkSync,
  openSync,
  readSync,
  closeSync,
  rmSync,
  writeSync
} from "node:fs";
import { Zip, ZipPassThrough, ZipDeflate } from "fflate";
import { UNIX_HOST, S_IFLNK, S_IFREG, READ_CHUNK_BYTES } from "./zip-archive.js";

function collectFiles(root: string, relative: string, keepLinks: boolean, out: string[]): void {
  const dir = path.join(root, relative);
  for (const dirent of readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${dirent.name}` : dirent.name;
    const stat = lstatSync(path.join(root, rel));
    if (stat.isDirectory()) collectFiles(root, rel, keepLinks, out);
    else if (stat.isFile() || (keepLinks && stat.isSymbolicLink())) out.push(rel);
  }
}

function addLink(zip: Zip, absolute: string, name: string, mtime: Date): void {
  const entry = new ZipPassThrough(name);
  entry.os = UNIX_HOST;
  entry.attrs = ((S_IFLNK | 0o777) << 16) >>> 0;
  entry.mtime = mtime;
  zip.add(entry);
  entry.push(new Uint8Array(Buffer.from(readlinkSync(absolute))), true);
}

function addFile(zip: Zip, root: string, rel: string, name: string): void {
  const absolute = path.join(root, rel);
  const stat = lstatSync(absolute);
  if (stat.isSymbolicLink()) return addLink(zip, absolute, name, stat.mtime);
  const mode = S_IFREG | (stat.mode & 0o777);
  const entry = new ZipDeflate(name, { level: 6 });
  entry.os = UNIX_HOST;
  entry.attrs = (mode << 16) >>> 0;
  entry.mtime = stat.mtime;
  zip.add(entry);
  const fd = openSync(absolute, "r");
  try {
    const chunk = Buffer.alloc(READ_CHUNK_BYTES);
    for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0;) {
      entry.push(new Uint8Array(chunk.subarray(0, n)), false);
      n = readSync(fd, chunk, 0, chunk.length, null);
    }
    entry.push(new Uint8Array(0), true);
  } finally {
    closeSync(fd);
  }
}

export interface ZipWriteOptions {
  /** Folder name every entry sits under, so the archive root holds the folder, not its loose contents. */
  rootName?: string;
  /** Store symlinks as link entries (target as data) instead of skipping them. */
  keepLinks?: boolean;
}

/**
 * Zip the regular files under `sourceDir` (links are skipped, never followed,
 * unless `keepLinks` stores them as links) into `destinationPath`, replacing
 * whatever was there.
 */
export function zipDirectorySync(
  sourceDir: string,
  destinationPath: string,
  options: ZipWriteOptions = {}
): void {
  // Before the listing: a destination inside the source must not be archived into itself.
  rmSync(destinationPath, { force: true });
  const files: string[] = [];
  collectFiles(sourceDir, "", options.keepLinks === true, files);
  files.sort();
  const out = openSync(destinationPath, "w", 0o600);
  try {
    const zip = new Zip((error, chunk) => {
      if (error) throw error;
      writeSync(out, chunk);
    });
    for (const rel of files) {
      addFile(zip, sourceDir, rel, options.rootName ? `${options.rootName}/${rel}` : rel);
    }
    zip.end();
  } catch (error) {
    rmSync(destinationPath, { force: true });
    throw error;
  } finally {
    closeSync(out);
  }
}
