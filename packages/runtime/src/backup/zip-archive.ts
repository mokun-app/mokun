/**
 * In-process zip for backups and setup bundles: no `zip` / `unzip` binary, so
 * the same code runs on macOS, Linux and Windows. Writing streams a directory
 * of regular files; reading validates the central directory first (names,
 * entry kinds, counts, declared sizes) and only then extracts, counting the
 * bytes it really writes so a lying header cannot expand past the cap.
 */

import {
  closeSync,
  chmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  rmSync,
  writeSync
} from "node:fs";
import path from "node:path";

import { isPathInside } from "@mokun/core";
import { Unzip, UnzipInflate, Zip, ZipDeflate, ZipPassThrough, type UnzipFile } from "fflate";

import { toError } from "../utils/unknown-error.js";
import { isUnsafeZipEntry } from "./backup-include.js";

/**
 * Entries an archive may list before import refuses it.
 * @provenance cap bounds the directory memory and inodes one import can claim
 */
export const ARCHIVE_MAX_ENTRIES = 1_000_000;

/** @provenance design one read buffer: large enough for few syscalls, small enough to stream a multi-gigabyte backup */
const READ_CHUNK_BYTES = 1024 * 1024;
// The rest are fixed values of the ZIP format (PKWARE APPNOTE) and of POSIX st_mode.
/** @provenance external */
const EOCD_SIGNATURE = 0x06054b50;
/** @provenance external end record plus the longest comment */
const EOCD_MAX_BYTES = 22 + 0xffff;
/** @provenance external */
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
/** @provenance external */
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
/** @provenance external */
const CENTRAL_SIGNATURE = 0x02014b50;
/** @provenance external */
const SENTINEL_16 = 0xffff;
/** @provenance external */
const SENTINEL_32 = 0xffffffff;
/** @provenance external */
const UNIX_HOST = 3;
/** @provenance external */
const S_IFMT = 0o170000;
/** @provenance external */
const S_IFREG = 0o100000;
/** @provenance external */
const S_IFDIR = 0o040000;
/** @provenance external */
const S_IFLNK = 0o120000;

export interface ZipLimits {
  maxEntries: number;
  maxExpandedBytes: number;
}

export interface ZipEntryInfo {
  name: string;
  directory: boolean;
  size: number;
  executable: boolean;
}

function fail(message: string): never {
  throw new Error(`Archive rejected: ${message}`);
}

function readExact(fd: number, length: number, position: number): Buffer {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = readSync(fd, buffer, done, length - done, position + done);
    if (n === 0) fail("the file ends early");
    done += n;
  }
  return buffer;
}

interface DirectoryLocation {
  count: number;
  size: number;
  offset: number;
}

function locateDirectory(fd: number, fileSize: number): DirectoryLocation {
  const tailLength = Math.min(fileSize, EOCD_MAX_BYTES);
  const tailStart = fileSize - tailLength;
  const tail = readExact(fd, tailLength, tailStart);
  let at = tail.length - 22;
  while (at >= 0 && tail.readUInt32LE(at) !== EOCD_SIGNATURE) at -= 1;
  if (at < 0) fail("not a zip file");
  const count = tail.readUInt16LE(at + 10);
  const size = tail.readUInt32LE(at + 12);
  const offset = tail.readUInt32LE(at + 16);
  if (count !== SENTINEL_16 && size !== SENTINEL_32 && offset !== SENTINEL_32) {
    return { count, size, offset };
  }
  const locatorAt = tailStart + at - 20;
  if (locatorAt < 0) fail("the zip64 locator is missing");
  const locator = readExact(fd, 20, locatorAt);
  if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIGNATURE) fail("the zip64 locator is missing");
  const recordAt = Number(locator.readBigUInt64LE(8));
  if (recordAt + 56 > fileSize) fail("the zip64 directory points past the end of the file");
  const record = readExact(fd, 56, recordAt);
  if (record.readUInt32LE(0) !== ZIP64_EOCD_SIGNATURE) fail("the zip64 directory is malformed");
  return {
    count: Number(record.readBigUInt64LE(32)),
    size: Number(record.readBigUInt64LE(40)),
    offset: Number(record.readBigUInt64LE(48))
  };
}

/** The 64-bit size fields a header defers to its zip64 extra block, in spec order. */
function zip64Sizes(extra: Buffer, wantSize: boolean): number | undefined {
  let at = 0;
  while (at + 4 <= extra.length) {
    const id = extra.readUInt16LE(at);
    const length = extra.readUInt16LE(at + 2);
    if (id === 0x0001 && wantSize && length >= 8) return Number(extra.readBigUInt64LE(at + 4));
    at += 4 + length;
  }
  return undefined;
}

function entryFromHeader(directory: Buffer, at: number): { entry: ZipEntryInfo; next: number } {
  if (at + 46 > directory.length || directory.readUInt32LE(at) !== CENTRAL_SIGNATURE) {
    fail("the directory is malformed");
  }
  const host = directory.readUInt8(at + 5);
  const flags = directory.readUInt16LE(at + 8);
  const method = directory.readUInt16LE(at + 10);
  let size = directory.readUInt32LE(at + 24);
  const nameLength = directory.readUInt16LE(at + 28);
  const extraLength = directory.readUInt16LE(at + 30);
  const commentLength = directory.readUInt16LE(at + 32);
  const attrs = directory.readUInt32LE(at + 38);
  const nameEnd = at + 46 + nameLength;
  const next = nameEnd + extraLength + commentLength;
  if (next > directory.length) fail("the directory is malformed");
  const name = directory.toString("utf8", at + 46, nameEnd);
  if (size === SENTINEL_32) {
    size = zip64Sizes(directory.subarray(nameEnd, nameEnd + extraLength), true) ?? size;
  }
  if (flags & 1) fail(`${name} is encrypted`);
  if (method !== 0 && method !== 8) fail(`${name} uses an unsupported compression method`);
  const mode = host === UNIX_HOST ? (attrs >>> 16) & S_IFMT : 0;
  const directoryEntry = name.endsWith("/");
  if (mode !== 0 && mode !== S_IFREG && mode !== S_IFDIR) {
    fail(`${name} is a link or special file`);
  }
  if (directoryEntry !== (mode === S_IFDIR) && mode !== 0) fail(`${name} has a conflicting type`);
  return {
    entry: {
      name,
      directory: directoryEntry,
      size,
      executable: host === UNIX_HOST && ((attrs >>> 16) & 0o100) !== 0
    },
    next
  };
}

function checkName(name: string, seen: Set<string>): void {
  const bare = name.replace(/\/$/, "");
  if (isUnsafeZipEntry(name) || name.includes("\\") || name.includes("\0") || bare === "") {
    fail(`${name} has an unsafe path`);
  }
  if (seen.has(bare)) fail(`${name} appears twice`);
  seen.add(bare);
}

/** Every entry of the central directory, validated: nothing has been written when this throws. */
export function readZipDirectory(archivePath: string, limits: ZipLimits): ZipEntryInfo[] {
  const fd = openSync(archivePath, "r");
  try {
    const fileSize = fstatSync(fd).size;
    const location = locateDirectory(fd, fileSize);
    if (location.count > limits.maxEntries) {
      fail(`it lists more than ${limits.maxEntries} entries`);
    }
    if (location.offset + location.size > fileSize) fail("the directory is malformed");
    const directory = readExact(fd, location.size, location.offset);
    const entries: ZipEntryInfo[] = [];
    const seen = new Set<string>();
    let declared = 0;
    for (let at = 0, i = 0; i < location.count; i += 1) {
      const { entry, next } = entryFromHeader(directory, at);
      checkName(entry.name, seen);
      declared += entry.size;
      if (declared > limits.maxExpandedBytes) fail("it expands beyond the size limit");
      entries.push(entry);
      at = next;
    }
    return entries;
  } finally {
    closeSync(fd);
  }
}

interface ExtractState {
  expanded: number;
  failure: Error | undefined;
  remaining: Set<string>;
}

function targetOf(root: string, name: string): string {
  const target = path.resolve(root, ...name.replace(/\/$/, "").split("/"));
  if (!isPathInside(root, target)) fail(`${name} resolves outside the target`);
  return target;
}

function receiveFile(
  file: UnzipFile,
  root: string,
  expected: Map<string, ZipEntryInfo>,
  limits: ZipLimits,
  state: ExtractState
): void {
  const info = expected.get(file.name);
  if (info?.directory) return;
  if (!info || !state.remaining.delete(file.name)) {
    fail(`${file.name} is not in the archive directory`);
  }
  const target = targetOf(root, file.name);
  mkdirSync(path.dirname(target), { recursive: true });
  const fd = openSync(target, "wx", 0o600);
  let written = 0;
  let open = true;
  const close = () => {
    if (open) closeSync(fd);
    open = false;
  };
  file.ondata = (error, chunk, final) => {
    try {
      if (error) throw error;
      written += chunk.length;
      state.expanded += chunk.length;
      if (written > info.size) fail(`${file.name} expands past its declared size`);
      if (state.expanded > limits.maxExpandedBytes) fail("it expands beyond the size limit");
      writeSync(fd, chunk);
      if (final) {
        close();
        chmodSync(target, info.executable ? 0o755 : 0o644);
      }
    } catch (caught) {
      state.failure ??= toError(caught);
      close();
    }
  };
  file.start();
}

/**
 * Extract `archivePath` into the existing, empty `targetDir`. The central
 * directory is validated in full before the first byte is written; a failure
 * afterwards leaves a partial `targetDir` for the caller to discard.
 */
export function extractZip(archivePath: string, targetDir: string, limits: ZipLimits): void {
  const root = path.resolve(targetDir);
  const entries = readZipDirectory(archivePath, limits);
  const expected = new Map(entries.map((entry) => [entry.name, entry]));
  const state: ExtractState = {
    expanded: 0,
    failure: undefined,
    remaining: new Set(entries.filter((e) => !e.directory).map((e) => e.name))
  };
  for (const entry of entries) {
    if (entry.directory) mkdirSync(targetOf(root, entry.name), { recursive: true });
  }
  const unzip = new Unzip((file) => {
    try {
      receiveFile(file, root, expected, limits, state);
    } catch (caught) {
      state.failure ??= toError(caught);
    }
  });
  unzip.register(UnzipInflate);
  const fd = openSync(archivePath, "r");
  try {
    const chunk = Buffer.alloc(READ_CHUNK_BYTES);
    for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0 && !state.failure; ) {
      unzip.push(new Uint8Array(chunk.subarray(0, n)), false);
      n = readSync(fd, chunk, 0, chunk.length, null);
    }
    if (!state.failure) unzip.push(new Uint8Array(0), true);
  } finally {
    closeSync(fd);
  }
  if (state.failure) throw state.failure;
  if (state.remaining.size > 0) fail("an entry listed in the directory has no data");
}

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
    for (let n = readSync(fd, chunk, 0, chunk.length, null); n > 0; ) {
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
