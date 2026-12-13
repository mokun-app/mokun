import {
  chmodSync,
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  unlinkSync,
  utimesSync,
  writeSync
} from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { noteSuppressedError } from "./unknown-error.js";

const MAX_LINK_HOPS = 40; // @provenance external — Linux/macOS SYMLOOP_MAX (ELOOP bound)

/**
 * The real target behind a symlink chain, including a dangling one (which the
 * write then creates). Only for callers whose path was already validated
 * against its real location (`followSymlinks`).
 */
function followLinkSync(filePath: string): string {
  let current = filePath;
  for (let hop = 0; hop < MAX_LINK_HOPS; hop += 1) {
    try {
      return realpathSync(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    let isLink = false;
    try {
      isLink = lstatSync(current).isSymbolicLink();
    } catch (error) {
      noteSuppressedError("atomic-write.followLink", error, "probe");
    }
    if (!isLink) return current;
    current = path.resolve(path.dirname(current), readlinkSync(current));
  }
  throw Object.assign(new Error(`too many symbolic links: ${filePath}`), { code: "ELOOP" });
}

async function followLink(filePath: string): Promise<string> {
  let current = filePath;
  for (let hop = 0; hop < MAX_LINK_HOPS; hop += 1) {
    try {
      return await fsp.realpath(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const isLink = await fsp.lstat(current).then(
      (stat) => stat.isSymbolicLink(),
      () => false
    );
    if (!isLink) return current;
    current = path.resolve(path.dirname(current), await fsp.readlink(current));
  }
  throw Object.assign(new Error(`too many symbolic links: ${filePath}`), { code: "ELOOP" });
}

export interface AtomicWriteOptions {
  /** Permission bits to set; by default an existing target keeps its own. */
  mode?: number;
  /** Modification time to stamp on the file before it replaces the target. */
  mtime?: Date;
  /**
   * Write through a symlink to its real target, so the link survives. Only for
   * paths a sandbox guard already resolved; by default the link itself is
   * replaced, so a link planted in a store directory (a cloned repo's
   * `.mokun/`) can never redirect an internal write elsewhere.
   */
  followSymlinks?: boolean;
  /**
   * Flush the data and the directory entry to disk before the write counts as
   * done, so a power cut leaves the old or the new file, never an empty one
   * (default true; ~10 ms per write measured against ~0.2 ms without). Only a
   * caller whose file is rebuilt on a miss (caches, indexes) turns it off.
   */
  durable?: boolean;
}

/** Make a directory's entries (a rename into it) survive a power cut; Windows cannot open a directory. */
export function fsyncDirSync(dir: string): void {
  try {
    const fd = openSync(dir, "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    noteSuppressedError("atomic-write.fsyncDir", error, "best-effort");
  }
}

export async function fsyncDir(dir: string): Promise<void> {
  try {
    const handle = await fsp.open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    noteSuppressedError("atomic-write.fsyncDir", error, "best-effort");
  }
}

function writeFileSyncFlushed(file: string, content: string | Uint8Array, durable: boolean): void {
  const fd = openSync(file, "w");
  try {
    const bytes = typeof content === "string" ? Buffer.from(content) : content;
    for (let offset = 0; offset < bytes.length; ) offset += writeSync(fd, bytes, offset);
    if (durable) fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Mode bits a replaced regular file keeps; a replaced link keeps none of its target's. */
function existingModeSync(target: string): number | undefined {
  try {
    const stat = lstatSync(target);
    return stat.isFile() ? stat.mode & 0o777 : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

async function existingMode(target: string): Promise<number | undefined> {
  return fsp.lstat(target).then(
    (stat) => (stat.isFile() ? stat.mode & 0o777 : undefined),
    () => undefined
  );
}

const TEMP_SIBLING = /\.[0-9a-f]{12}\.tmp$/;

function tempSibling(target: string): string {
  return `${target}.${crypto.randomBytes(6).toString("hex")}.tmp`;
}

/** Whether `name` is the short-lived sibling an atomic write renames onto its target. */
export function isAtomicTempSibling(name: string): boolean {
  return TEMP_SIBLING.test(name);
}

/**
 * Write a file atomically: data goes to a .tmp sibling of the real target, then
 * rename overwrites it. On macOS/Linux rename is atomic within the same filesystem,
 * so readers never see partial content. A replaced file keeps its permission
 * bits; with `followSymlinks` a symlink stays a symlink.
 */
export function writeFileAtomic(
  filePath: string,
  content: string | Uint8Array,
  options: AtomicWriteOptions = {}
): void {
  const target = options.followSymlinks ? followLinkSync(filePath) : filePath;
  mkdirSync(path.dirname(target), { recursive: true });
  const tmp = tempSibling(target);
  try {
    const durable = options.durable !== false;
    writeFileSyncFlushed(tmp, content, durable);
    const mode = options.mode ?? existingModeSync(target);
    if (mode !== undefined) chmodSync(tmp, mode);
    if (options.mtime) utimesSync(tmp, options.mtime, options.mtime);
    renameSync(tmp, target);
    if (durable) fsyncDirSync(path.dirname(target));
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch (error) {
      noteSuppressedError("atomic-write.writeFileAtomic", error, "best-effort");
    }
    throw err;
  }
}

/**
 * How often an update recomputes on content another writer replaced meanwhile.
 * @provenance design
 */
const UPDATE_ATTEMPTS = 5;

function readTextOrUndefined(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Read-modify-write of one file for writers in several processes: `update`
 * gets what is on disk now (`undefined` when there is no file) and returns the
 * new content, or `undefined` / the same text for no write. A file another
 * writer replaced between the read and the write is read again, so neither
 * update is lost; `update` may run more than once and must not keep state.
 */
export function updateFileAtomic(
  filePath: string,
  update: (current: string | undefined) => string | undefined,
  options: AtomicWriteOptions = {}
): void {
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt += 1) {
    const before = readTextOrUndefined(filePath);
    const next = update(before);
    if (next === undefined || next === before) return;
    if (readTextOrUndefined(filePath) !== before) continue;
    writeFileAtomic(filePath, next, options);
    return;
  }
  throw new Error(`${path.basename(filePath)} keeps changing under other writers`);
}

/** Async twin for large or binary payloads (Office / PDF bytes, editor saves). */
export async function writeFileAtomicAsync(
  filePath: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {}
): Promise<void> {
  const target = options.followSymlinks ? await followLink(filePath) : filePath;
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const tmp = tempSibling(target);
  try {
    const durable = options.durable !== false;
    const handle = await fsp.open(tmp, "w");
    try {
      await handle.writeFile(data);
      if (durable) await handle.sync();
    } finally {
      await handle.close();
    }
    const mode = options.mode ?? (await existingMode(target));
    if (mode !== undefined) await fsp.chmod(tmp, mode);
    if (options.mtime) await fsp.utimes(tmp, options.mtime, options.mtime);
    await fsp.rename(tmp, target);
    if (durable) await fsyncDir(path.dirname(target));
  } catch (err) {
    await fsp.unlink(tmp).catch((error: unknown) => {
      noteSuppressedError("atomic-write.writeFileAtomicAsync", error, "best-effort");
    });
    throw err;
  }
}
