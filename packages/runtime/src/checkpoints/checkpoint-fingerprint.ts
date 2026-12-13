/**
 * Post-write fingerprints for conflict-checked model revert.
 *
 * Directory trees hash as a Merkle tree (a directory's hash covers its
 * children's names, kinds and hashes), memoized per batch: fingerprinting a
 * subject and every entry under it hashes each file ONCE instead of once per
 * ancestor. A tree over the snapshot bounds is unhashable — callers treat
 * that as "never matches", so a revert fails closed instead of deleting
 * unseen user edits. Every path is fingerprinted independently: one
 * unreadable path never aborts the batch.
 */

import { createHash } from "node:crypto";
import { closeSync, openSync, readdirSync, readlinkSync, readSync } from "node:fs";
import path from "node:path";

import {
  lstatOrNull,
  MAX_TREE_SNAPSHOT_BYTES,
  MAX_TREE_SNAPSHOT_ENTRIES,
  type Fingerprint
} from "./checkpoint-entry.js";

export function sha256(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Streamed file hash — large files are never held in memory. */
function sha256File(absPath: string): string {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = openSync(absPath, "r");
  try {
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

interface TreeHash {
  hash: string | null;
  entries: number;
  bytes: number;
}

/** One batch's memo — create per fingerprinting pass. */
export class FingerprintCache {
  private readonly trees = new Map<string, TreeHash>();

  private hashDir(absPath: string): TreeHash {
    const cached = this.trees.get(absPath);
    if (cached) return cached;
    const hash = createHash("sha256");
    let entries = 0;
    let bytes = 0;
    let ok = true;
    for (const name of readdirSync(absPath).sort()) {
      const childAbs = path.join(absPath, name);
      const stat = lstatOrNull(childAbs);
      if (!stat) continue;
      entries += 1;
      if (stat.isSymbolicLink()) {
        hash.update(`L:${name}:${readlinkSync(childAbs)}\n`);
      } else if (stat.isDirectory()) {
        const child = this.hashDir(childAbs);
        entries += child.entries;
        bytes += child.bytes;
        if (child.hash === null) ok = false;
        else hash.update(`D:${name}:${child.hash}\n`);
      } else if (stat.isFile()) {
        bytes += stat.size;
        if (bytes > MAX_TREE_SNAPSHOT_BYTES) ok = false;
        else hash.update(`F:${name}:${sha256File(childAbs)}\n`);
      } else {
        ok = false;
      }
      if (!ok || entries > MAX_TREE_SNAPSHOT_ENTRIES) {
        ok = false;
        break;
      }
    }
    const result: TreeHash = { hash: ok ? hash.digest("hex") : null, entries, bytes };
    this.trees.set(absPath, result);
    return result;
  }

  /** Post-write fingerprint of whatever now sits at `absPath`. */
  fingerprint(absPath: string): Fingerprint {
    try {
      const stat = lstatOrNull(absPath);
      if (!stat) return { exists: false };
      if (stat.isSymbolicLink()) {
        return { exists: true, sha256: sha256(`symlink:${readlinkSync(absPath)}`) };
      }
      if (stat.isDirectory()) {
        const tree = this.hashDir(absPath);
        return tree.hash ? { exists: true, sha256: `tree:${tree.hash}` } : { exists: true };
      }
      return { exists: true, sha256: sha256File(absPath) };
    } catch (error) {
      // Unreadable now → unverifiable (never matches), but the batch goes on.
      console.warn("[checkpoint] fingerprint failed:", absPath, error);
      return { exists: true };
    }
  }
}

/** Does the current state still equal the recorded post-write fingerprint? */
export function fingerprintMatches(
  recorded: Fingerprint,
  absPath: string,
  cache: FingerprintCache = new FingerprintCache()
): boolean {
  const current = cache.fingerprint(absPath);
  if (!recorded.exists) return !current.exists;
  // An unhashable (over-budget / unreadable) tree never matches — fail closed.
  if (!recorded.sha256 || !current.sha256) return false;
  return current.exists && current.sha256 === recorded.sha256;
}
