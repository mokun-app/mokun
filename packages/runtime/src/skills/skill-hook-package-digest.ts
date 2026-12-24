/**
 * The skill-hook package: exactly the files Mokun copies into the host-owned
 * snapshot approved hooks run from (`skill-hook-snapshot.ts`), and their digest
 * for the skill-hook trust hash. One listing feeds both, so the digest covers
 * everything the snapshot contains:
 *
 *  - every regular file under the package root, `node_modules/` included
 *    (hooks may need their dependencies); only `.git/` directories are left
 *    out — they are neither digested nor copied, so nothing can run from them.
 *    The same holds for the root's install record of a local install, so that
 *    record never asks for approval. A registry install's record is part of
 *    the package: approvals cover it;
 *  - sorted POSIX relative paths, full file contents (sha256 of the bytes read
 *    through a no-follow descriptor) and the executable bit;
 *  - symlinks by their link text (copied verbatim, never followed); a link
 *    that is absolute, resolves (by the kernel) outside the package, or does
 *    not resolve at all makes the package unpinnable — a dangling link is only
 *    lexically "inside" and can be completed later from a writable place;
 *  - more than `SKILL_HOOK_PACKAGE_MAX_ENTRIES` files or
 *    `SKILL_HOOK_PACKAGE_MAX_BYTES` of content → no digest (fail closed: such a
 *    package cannot be pinned, so its hooks never run). Other file types
 *    (sockets, FIFOs) are neither digested nor copied.
 *
 * Digests are cached per real root behind a stat fingerprint (path, size,
 * mode, mtime, ctime, inode), so repeated checks re-stat the tree but do not
 * re-read it.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { isLocalInstallRecord, SKILL_PROVENANCE_FILE } from "./skill-install-swap.js";
import { describeSkillPackageLink } from "./skill-package-links.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export const SKILL_HOOK_PACKAGE_MAX_ENTRIES = 20_000; // @provenance cap
export const SKILL_HOOK_PACKAGE_MAX_BYTES = 64 * 1024 * 1024; // @provenance cap
const SKIPPED_DIRS: ReadonlySet<string> = new Set([".git"]);

export interface SkillHookPackageEntry {
  /** POSIX path relative to the package root. */
  rel: string;
  abs: string;
  /** `lstat` of the entry. */
  stat: fs.Stats;
  /** Link text for symlinks (copied verbatim). */
  link?: string;
}

export type SkillHookPackageListing =
  { ok: true; entries: SkillHookPackageEntry[] } | { ok: false; reason: string };

/** Every snapshot entry of the package at `realRoot` (already realpath'd), sorted. */
export function listSkillHookPackage(realRoot: string): SkillHookPackageListing {
  const out: SkillHookPackageEntry[] = [];
  const pending: string[] = [""];
  let bytes = 0;
  try {
    while (pending.length > 0) {
      const relDir = pending.pop()!;
      for (const name of fs.readdirSync(path.join(realRoot, relDir)).sort()) {
        const rel = relDir ? `${relDir}/${name}` : name;
        const abs = path.join(realRoot, rel);
        const stat = fs.lstatSync(abs);
        if (rel === SKILL_PROVENANCE_FILE && stat.isFile() && isLocalInstallRecord(abs)) continue;
        if (stat.isDirectory()) {
          if (!SKIPPED_DIRS.has(name)) pending.push(rel);
          continue;
        }
        if (stat.isSymbolicLink()) {
          const link = describeSkillPackageLink(realRoot, realRoot, abs);
          if (link.escapes) return { ok: false, reason: `\`${rel}\` links outside the package` };
          if (link.dangling)
            return { ok: false, reason: `\`${rel}\` is a link that does not resolve` };
          out.push({ rel, abs, stat, link: link.target });
        } else if (stat.isFile()) {
          bytes += stat.size;
          if (bytes > SKILL_HOOK_PACKAGE_MAX_BYTES) {
            return { ok: false, reason: `more than ${formatMiB(SKILL_HOOK_PACKAGE_MAX_BYTES)}` };
          }
          out.push({ rel, abs, stat });
        }
        if (out.length > SKILL_HOOK_PACKAGE_MAX_ENTRIES) {
          return { ok: false, reason: `more than ${SKILL_HOOK_PACKAGE_MAX_ENTRIES} files` };
        }
      }
    }
  } catch (error) {
    return {
      ok: false,
      reason: `unreadable (${unknownErrorMessage(error)})`
    };
  }
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { ok: true, entries: out };
}

function formatMiB(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

/** Contents of a package file, read through a descriptor that refuses a swapped-in link. */
export function readSkillHookPackageFile(abs: string): Buffer {
  const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`${abs} is no longer a regular file`);
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function isExecutableMode(mode: number): boolean {
  return (mode & 0o111) !== 0;
}

/**
 * Incremental package digest. The live check and the snapshot copy feed it the
 * same records (the snapshot from the bytes it actually wrote), so equal
 * digests mean equal packages.
 */
export class SkillHookPackageDigest {
  private readonly hash = createHash("sha256").update("mokun-skill-package/v2\n");

  addFile(rel: string, executable: boolean, content: Buffer): void {
    const sha = createHash("sha256").update(content).digest("hex");
    this.hash.update(`F ${rel}\0${executable ? "x" : "-"}\0${content.length}\0${sha}\n`);
  }

  addLink(rel: string, target: string): void {
    this.hash.update(`L ${rel}\0${target}\n`);
  }

  digest(): string {
    return this.hash.digest("hex");
  }
}

function statFingerprint(entries: readonly SkillHookPackageEntry[]): string {
  const hash = createHash("sha256");
  for (const { rel, link, stat: s } of entries) {
    hash.update(`${rel}\0${link ?? ""}\0${s.size}:${s.mode}:${s.mtimeMs}:${s.ctimeMs}:${s.ino}\n`);
  }
  return hash.digest("hex");
}

const digestCache = new Map<string, { fingerprint: string; digest: string }>();

/**
 * `sha256` hex digest of the package at `realRoot` (already realpath'd), or
 * undefined when it cannot be read or pinned.
 */
export function computeSkillPackageDigest(realRoot: string): string | undefined {
  const listing = listSkillHookPackage(realRoot);
  if (!listing.ok) return undefined;
  const fingerprint = statFingerprint(listing.entries);
  const cached = digestCache.get(realRoot);
  if (cached?.fingerprint === fingerprint) return cached.digest;
  const digest = new SkillHookPackageDigest();
  try {
    for (const entry of listing.entries) {
      if (entry.link !== undefined) digest.addLink(entry.rel, entry.link);
      else {
        digest.addFile(
          entry.rel,
          isExecutableMode(entry.stat.mode),
          readSkillHookPackageFile(entry.abs)
        );
      }
    }
  } catch (error) {
    noteSuppressedError("skill-hook-package-digest.computeSkillPackageDigest", error, "probe");
    return undefined; // a file vanished, was swapped for a link, or became unreadable mid-read
  }
  const value = digest.digest();
  digestCache.set(realRoot, { fingerprint, digest: value });
  return value;
}
