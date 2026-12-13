/**
 * Where checkpoint entries live — the checkpoint plane's view of the shared
 * canonical path identity (`tools/workspace-write/path-identity.ts`).
 *
 * A path is tracked when its canonical identity is strictly inside the
 * workspace root (entry path = workspace-relative) or inside an authorized
 * extra write root such as the session working folder (entry path = absolute
 * canonical). The workspace root itself, anything containing the checkpoint
 * store, and anything inside it are protected; everything else is untracked.
 * Sandbox validation and checkpointing resolve spellings the SAME way, so a
 * case variant or a /var ↔ /private/var alias can never be "outside" for one
 * and "inside" for the other.
 */

import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

import {
  canonicalizeFsPath,
  isCaseInsensitiveVolume,
  relativeInside,
  type CanonicalPath
} from "../tools/workspace-write/path-identity.js";
import { keptRestoreTarget } from "../chat/chat-kept.js";
import { protectedWriteReason } from "../project-state/project-state-dir.js";
import type { EntryPathSpace } from "./checkpoint-preimage.js";

export type LocatedPath =
  | {
      status: "tracked";
      abs: string;
      entryPath: string;
      space: EntryPathSpace;
      /** Set for entries under an extra write root (absolute entry paths). */
      extraRoot?: string;
    }
  | { status: "protected"; reason: string }
  | { status: "untracked"; reason: string };

export function rootIdentity(root: string): CanonicalPath {
  const resolved = path.resolve(root);
  // Not created yet → lexical is all there is.
  return canonicalizeFsPath(existsSync(resolved) ? realpathSync.native(resolved) : resolved);
}

export class CheckpointPathSpace {
  private workspaceIdentity: CanonicalPath | undefined;

  constructor(readonly workspaceRoot: string) {}

  private workspace(): CanonicalPath {
    // Cache once the root exists (its realpath is then stable).
    if (this.workspaceIdentity) return this.workspaceIdentity;
    const identity = rootIdentity(this.workspaceRoot);
    if (existsSync(this.workspaceRoot)) this.workspaceIdentity = identity;
    return identity;
  }

  /** Where a path of a unit the chat has since kept in the project sits now (`chat-kept.ts`); null when it was not kept. */
  kept(entryPath: string): { abs: string; root: string } | null {
    return keptRestoreTarget(this.workspaceRoot, entryPath);
  }

  /** Classify a path (absolute, or relative to the workspace root). */
  locate(filePath: string, writeRoots: readonly string[] = []): LocatedPath {
    const abs = path.resolve(this.workspaceRoot, filePath);
    const reason = protectedWriteReason(abs, [this.workspaceRoot, ...writeRoots]);
    if (reason) return { status: "protected", reason };
    const identity = canonicalizeFsPath(abs);
    const workspace = this.workspace();
    const rel = relativeInside(workspace, identity);
    if (rel) {
      return {
        status: "tracked",
        abs: path.join(workspace.path, rel),
        entryPath: rel,
        space: {
          rootAbs: workspace.path,
          toEntryPath: (childAbs) => path.relative(workspace.path, childAbs)
        }
      };
    }
    for (const root of writeRoots) {
      const extra = rootIdentity(root);
      const extraRel = relativeInside(extra, identity);
      if (!extraRel) continue;
      const entryPath = path.join(extra.path, extraRel);
      return {
        status: "tracked",
        abs: entryPath,
        entryPath,
        extraRoot: extra.path,
        space: { rootAbs: extra.path, toEntryPath: (childAbs) => childAbs }
      };
    }
    return { status: "untracked", reason: "outside the workspace" };
  }

  /**
   * Absolute path of a manifest entry for a RESTORE. Refuses entries whose
   * canonical identity escapes their root (a symlinked folder that now points
   * outside, a crafted manifest) or that touch the checkpoint store.
   */
  restoreTarget(entryPath: string, extraRoots: readonly string[]): string {
    const abs = path.isAbsolute(entryPath) ? entryPath : path.join(this.workspaceRoot, entryPath);
    const identity = canonicalizeFsPath(abs);
    const allowed = path.isAbsolute(entryPath) ? extraRoots.map(rootIdentity) : [this.workspace()];
    if (!allowed.some((root) => Boolean(relativeInside(root, identity)))) {
      throw new Error("refused: the path now resolves outside the workspace");
    }
    const reason = protectedWriteReason(abs, [this.workspaceRoot, ...extraRoots]);
    if (reason) throw new Error(`refused: ${reason}`);
    return abs;
  }

  /** Root bounding an entry (for parent-chain repair). */
  rootOf(entryPath: string, extraRoots: readonly string[]): string {
    if (!path.isAbsolute(entryPath)) return this.workspaceRoot;
    const identity = canonicalizeFsPath(entryPath);
    for (const root of extraRoots) {
      const extra = rootIdentity(root);
      if (relativeInside(extra, identity)) return extra.path;
    }
    return path.dirname(entryPath);
  }

  /** Comparison key for entry paths (case-folded on a case-insensitive workspace volume). */
  keyOf(entryPath: string): string {
    const normalized = path.normalize(entryPath).normalize("NFC");
    return this.foldsCase() ? normalized.toLowerCase() : normalized;
  }

  private caseFolding: boolean | undefined;

  private foldsCase(): boolean {
    if (this.caseFolding !== undefined) return this.caseFolding;
    const folds = isCaseInsensitiveVolume(this.workspace().path);
    if (this.workspaceIdentity) this.caseFolding = folds;
    return folds;
  }
}
