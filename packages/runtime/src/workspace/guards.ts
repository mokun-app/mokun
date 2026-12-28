import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import * as path from "node:path";

import {
  canonicalizeFsPath,
  projectConsentFileReason,
  relativeInside
} from "../utils/path-identity.js";
import { protectedWriteReason } from "../project-state/project-state-dir.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { expandHome } from "./workspace-path-resolve.js";
import { isSandboxSecretPath } from "./mokun-state-paths.js";

/** Files above this size skip content hashing and fall back to mtime. */
const HASH_SIZE_CAP_BYTES = 4_000_000; // @provenance cap

function hashString(content: string): string {
  return createHash("sha1").update(content).digest("hex");
}

/** Hash the file's current bytes, or null if missing/unreadable/too large. */
function hashFileSync(absPath: string): string | null {
  try {
    if (statSync(absPath).size > HASH_SIZE_CAP_BYTES) return null;
    return hashString(readFileSync(absPath, "utf8"));
  } catch (error) {
    noteSuppressedError("guards.hashFileSync", error, "probe");
    return null;
  }
}

/**
 * Tracks what the agent last saw of each file so a genuinely external edit is
 * caught while harmless churn is not. Detection is content-hash first: a bare
 * `touch`, an identical rewrite (e.g. a formatter or CodeGraph's watcher poking
 * the file), or the agent's own write racing the fs watcher all leave the bytes
 * unchanged and must NOT count as "modified outside the agent". mtime is only a
 * fallback for files too large to hash.
 */
export class ReadStateTracker {
  private static readonly MAX_TRACKED_FILES = 2000; // @provenance cap

  private fileStates = new Map<string, number>();
  private fileHashes = new Map<string, string>();
  private externalModifications = new Set<string>();

  /**
   * Record what the agent now knows of a file (after a read or write). Pass the
   * exact `content` written to avoid a re-read; otherwise the current file bytes
   * are hashed.
   */
  record(absPath: string, mtime: number, content?: string): void {
    if (this.fileStates.has(absPath)) {
      this.fileStates.delete(absPath);
    } else if (this.fileStates.size >= ReadStateTracker.MAX_TRACKED_FILES) {
      const oldest = this.fileStates.keys().next().value;
      if (oldest !== undefined) {
        this.fileStates.delete(oldest);
        this.fileHashes.delete(oldest);
      }
    }
    this.fileStates.set(absPath, mtime);
    const hash = content !== undefined ? hashString(content) : hashFileSync(absPath);
    if (hash) this.fileHashes.set(absPath, hash);
    else this.fileHashes.delete(absPath);
    this.externalModifications.delete(absPath);
  }

  /** Whether this tracker has seen the file; it starts empty after a restart or resume. */
  hasRecord(absPath: string): boolean {
    return this.fileStates.has(absPath);
  }

  /** Check if the file has been modified since it was last read by the agent. */
  async isStale(absPath: string): Promise<boolean> {
    const lastMtime = this.fileStates.get(absPath);
    if (lastMtime === undefined) return true; // Never read = stale by policy

    // Content hash wins when available: a touch that leaves the bytes unchanged
    // is not stale, even though its mtime advanced.
    const knownHash = this.fileHashes.get(absPath);
    if (knownHash !== undefined) {
      const current = hashFileSync(absPath);
      if (current !== null) return current !== knownHash;
    }

    try {
      const currentStats = await stat(absPath);
      return currentStats.mtimeMs > lastMtime;
    } catch (error) {
      noteSuppressedError("guards.isStale", error, "probe");
      return true; // File missing = stale
    }
  }

  markExternalModification(absPath: string): void {
    this.externalModifications.add(absPath);
  }

  clearExternalModification(absPath: string): void {
    this.externalModifications.delete(absPath);
  }

  isExternallyModified(absPath: string): boolean {
    if (!this.externalModifications.has(absPath)) return false;
    // The fs watcher flagged it — but verify the bytes actually changed. A
    // formatter/watcher touch or the agent's own write that raced the watcher
    // leaves content identical to what the agent last recorded; clear the false
    // alarm instead of trapping the model in a re-read loop.
    const knownHash = this.fileHashes.get(absPath);
    if (knownHash !== undefined && hashFileSync(absPath) === knownHash) {
      this.externalModifications.delete(absPath);
      return false;
    }
    return true;
  }

  clear(): void {
    this.fileStates.clear();
    this.fileHashes.clear();
    this.externalModifications.clear();
  }
}

/**
 * What a write may wait for the previous write of the same file: far above a
 * local write, so only a holder stuck on a stalled filesystem or a lost
 * release reaches it.
 * @provenance cap
 */
const FILE_LOCK_WAIT_MS = 60_000;

type LockWaiter = { grant: () => void };

/**
 * Per-path FIFO lock for atomic writes. A held lock is handed straight to the
 * next waiter, so writers of one file run in arrival order; a waiter gives up
 * with a "file busy" error at the deadline (or when its signal aborts) instead
 * of queueing behind a stuck holder forever.
 */
export class FileLock {
  private static held = new Map<string, LockWaiter[]>();

  static acquire(
    absPath: string,
    options: { signal?: AbortSignal; waitMs?: number } = {}
  ): Promise<void> {
    const queue = FileLock.held.get(absPath);
    if (!queue) {
      FileLock.held.set(absPath, []);
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const { signal } = options;
      if (signal?.aborted) return reject(new Error(`Cancelled while waiting for ${absPath}.`));
      const waiter: LockWaiter = { grant: () => undefined };
      const settle = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const leave = (error: Error): void => {
        const at = queue.indexOf(waiter);
        if (at < 0) return;
        queue.splice(at, 1);
        settle();
        reject(error);
      };
      const onAbort = (): void => leave(new Error(`Cancelled while waiting for ${absPath}.`));
      const waitMs = options.waitMs ?? FILE_LOCK_WAIT_MS;
      const timer = setTimeout(
        () =>
          leave(
            new Error(
              `File busy: ${absPath} is held by another write that did not finish within ${Math.round(waitMs / 1000)}s. Try again.`
            )
          ),
        waitMs
      );
      waiter.grant = () => {
        settle();
        resolve();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      queue.push(waiter);
    });
  }

  static release(absPath: string): void {
    const queue = FileLock.held.get(absPath);
    if (!queue) return;
    const next = queue.shift();
    if (next) next.grant();
    else FileLock.held.delete(absPath);
  }

  /**
   * Run `fn` holding the locks of every distinct file in `absPaths`. Spellings
   * of one file collapse to a single lock (a second acquire of a held path
   * never returns), locks are taken in one global order, and only locks that
   * were actually acquired are released — also when acquisition or `fn` throws.
   */
  static async withLocks<T>(absPaths: readonly string[], fn: () => Promise<T>): Promise<T> {
    const byIdentity = new Map<string, string>();
    for (const absPath of absPaths) {
      const { key } = canonicalizeFsPath(absPath);
      if (!byIdentity.has(key)) byIdentity.set(key, absPath);
    }
    const ordered = [...byIdentity.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, absPath]) => absPath);
    const held: string[] = [];
    try {
      for (const absPath of ordered) {
        await FileLock.acquire(absPath);
        held.push(absPath);
      }
      return await fn();
    } finally {
      for (const absPath of held.reverse()) FileLock.release(absPath);
    }
  }
}

export interface SandboxAccess {
  /**
   * `write` (create / edit / delete / move) additionally refuses — under any
   * spelling — the write roots themselves, their ancestors, and the
   * harness-owned checkpoint store (see `path-identity.ts`). Reads may name them.
   */
  access?: "read" | "write";
}

type SandboxEscapeKind = "outside" | "link" | "dangling";

const SANDBOX_ESCAPE_CAUSE: Record<SandboxEscapeKind, string> = {
  outside: "the path is outside the workspace and every granted folder",
  link: "the path goes through a link that points outside the allowed folders",
  dangling: "a link on the path is broken, so where it leads cannot be checked"
};

/**
 * The one refusal for a path that leaves the sandbox: which cause, where the
 * path really points, and the folders that are open, so the retry can be a
 * workspace-relative path instead of a guess.
 */
export function sandboxEscapeMessage(
  kind: SandboxEscapeKind,
  input: string,
  resolved: string,
  roots: readonly string[]
): string {
  const where = resolved === input ? "" : ` (resolves to ${resolved})`;
  return `Path escapes workspace sandbox: ${input}${where}. ${SANDBOX_ESCAPE_CAUSE[kind]}. Open folders: ${roots.join(", ")}. Use a path relative to the workspace root.`;
}

/**
 * Validates that a path is within the workspace root or one of the extra
 * allowed roots (e.g. global skill directories). Expands leading `~/`.
 */
export function validateSandbox(
  workspaceRoot: string,
  relativePath: string,
  extraRoots?: string[],
  options: SandboxAccess = {}
): string {
  const resolved = path.resolve(workspaceRoot, expandHome(relativePath));
  // Membership by canonical identity (case-folded per volume, aliases like
  // /var → /private/var resolved) — the same identity the checkpoint plane uses.
  const roots = uniqueRoots(
    [workspaceRoot, ...(extraRoots ?? [])].flatMap((root) => [
      path.resolve(root),
      canonicalExistingPath(root)
    ])
  ).map((root) => canonicalizeFsPath(root));

  const isInRoot = (candidate: string) => {
    const identity = canonicalizeFsPath(candidate);
    return roots.some((root) => relativeInside(root, identity) !== null);
  };

  const allowed = [workspaceRoot, ...(extraRoots ?? [])];
  if (!isInRoot(resolved)) {
    const lexicallyInside = allowed.some((root) => {
      const rel = path.relative(path.resolve(root), resolved);
      return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
    });
    throw new Error(
      lexicallyInside
        ? sandboxEscapeMessage("link", relativePath, canonicalExistingPath(resolved), allowed)
        : sandboxEscapeMessage("outside", relativePath, resolved, allowed)
    );
  }

  const realTarget = realTargetPath(resolved, allowed, relativePath);
  if (!isInRoot(realTarget)) {
    throw new Error(sandboxEscapeMessage("link", relativePath, realTarget, allowed));
  }

  // A granted or approved folder never opens a credential store (~/.ssh, ~/.npmrc,
  // browser profiles, the runtime's own secrets); the workspace itself is the user's project.
  const workspace = canonicalizeFsPath(canonicalExistingPath(workspaceRoot));
  if (
    relativeInside(workspace, canonicalizeFsPath(realTarget)) === null &&
    (isSandboxSecretPath(resolved) || isSandboxSecretPath(realTarget))
  ) {
    throw new Error(
      `Refused to open ${relativePath}: it is a credential store and stays closed to file tools.`
    );
  }

  if (options.access === "write") {
    const writeRoots = [workspaceRoot, ...(extraRoots ?? [])];
    // Both the named object and what it resolves to: a link to the root is refused too.
    const reason =
      protectedWriteReason(resolved, writeRoots) ??
      (realTarget !== resolved ? protectedWriteReason(realTarget, writeRoots) : null) ??
      (canonicalizeFsPath(resolved).key !== canonicalizeFsPath(realTarget).key
        ? projectConsentFileReason(realTarget, writeRoots)
        : null);
    if (reason) {
      throw new Error(`Refused to write, delete or move ${relativePath}: ${reason}.`);
    }
  }

  return resolved;
}

/** `validateSandbox` for a mutation — see {@link SandboxAccess}. */
export function validateWriteTarget(
  workspaceRoot: string,
  relativePath: string,
  extraRoots?: string[]
): string {
  return validateSandbox(workspaceRoot, relativePath, extraRoots, { access: "write" });
}

/** The real path of what exists there, else the path as it is resolved. */
export function canonicalExistingPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function uniqueRoots(roots: string[]): string[] {
  return Array.from(new Set(roots.map((root) => path.resolve(root))));
}

function realTargetPath(targetPath: string, allowed: string[], input: string): string {
  try {
    return realpathSync(targetPath);
  } catch {
    if (entryExists(targetPath)) {
      throw new Error(sandboxEscapeMessage("dangling", input, targetPath, allowed));
    }
  }

  // lstat, not existsSync: a dangling symlink "does not exist" to existsSync, so
  // `ws/link/x` (link dangling, pointing outside) would pass as a missing tail.
  const missingSegments: string[] = [];
  let cursor = targetPath;
  while (!entryExists(cursor)) {
    missingSegments.unshift(path.basename(cursor));
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  let base: string;
  try {
    base = realpathSync(cursor);
  } catch {
    if (entryExists(cursor)) {
      throw new Error(sandboxEscapeMessage("dangling", input, targetPath, allowed));
    }
    base = path.resolve(cursor);
  }
  return path.resolve(base, ...missingSegments);
}

function entryExists(targetPath: string): boolean {
  try {
    lstatSync(targetPath);
    return true;
  } catch (error) {
    noteSuppressedError("guards.entryExists", error, "probe");
    return false;
  }
}
