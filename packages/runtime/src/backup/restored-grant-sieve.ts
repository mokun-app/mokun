/**
 * The one test every restored grant passes: inside its owner's own folder or
 * active here already, else it is set aside. Plus what that means for a project
 * or design folder record.
 */

import path from "node:path";

import { isPathInsideOrSame } from "@mokun/core";

import { canonicalizeSandboxPath } from "../tools/shell-sandbox/sandbox-canonical-path.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  restoredGrantId,
  type RestoredGrant,
  type RestoredGrantOwnerType
} from "./restored-grant-store.js";

export interface Owner {
  type: RestoredGrantOwnerType;
  id: string;
  /** The folders whose insides need no grant of their own. */
  roots: string[];
  /** What a relative path of the record starts from. */
  base?: string;
}

/** What is granted here today, and the grants taken out of the archive. */
export interface Sieve {
  active: ReadonlySet<string>;
  taken: RestoredGrant[];
}

export function isInside(roots: readonly string[], folder: string): boolean {
  if (!path.isAbsolute(folder)) return false;
  const real = canonicalizeSandboxPath(folder);
  return roots.some((root) => isPathInsideOrSame(canonicalizeSandboxPath(root), real));
}

/** True when `grant` is active here already; otherwise it is set aside when `record` is set. */
export function setAsideUnlessActive(sieve: Sieve, grant: RestoredGrant, record: boolean): boolean {
  if (sieve.active.has(restoredGrantId(grant))) return true;
  if (record) sieve.taken.push(grant);
  return false;
}

/** True when `grant` may arrive as it is; otherwise it is set aside. */
export function passes(sieve: Sieve, owner: Owner, grant: RestoredGrant, record: boolean): boolean {
  return isInside(owner.roots, grant.path) || setAsideUnlessActive(sieve, grant, record);
}

export function ownedGrant(
  owner: Owner,
  kind: RestoredGrant["kind"],
  folder: string,
  label?: unknown
): RestoredGrant {
  return {
    kind,
    ownerType: owner.type,
    ownerId: owner.id,
    path: folder,
    access: kind === "working-folder" || kind === "worktree" ? "write" : "read",
    ...(typeof label === "string" ? { label } : {})
  };
}

function documentGrant(
  owner: Owner,
  row: Record<string, unknown>,
  storedPath: string
): RestoredGrant {
  const file = path.resolve(owner.base ?? "", storedPath);
  return { ...ownedGrant(owner, "document", file, row.name), document: row };
}

type Test = (item: unknown) => boolean;

/** The record's entries of each list that need no grant or may arrive. */
function listTests(sieve: Sieve, owner: Owner, record: boolean): Record<string, Test> {
  const ok = (kind: RestoredGrant["kind"], folder: string, label?: unknown): boolean =>
    passes(sieve, owner, ownedGrant(owner, kind, folder, label), record);
  return {
    readOnlyPaths: (item) =>
      !isRecord(item) ||
      typeof item.path !== "string" ||
      item.enabled === false ||
      ok("read-only", item.path.trim(), item.label),
    memoryLinks: (link) =>
      typeof link !== "string" || link === owner.id || ok("memory-link", link.trim()),
    // A document with a `ref` is resolved inside the project library and nowhere else.
    documents: (item) =>
      !isRecord(item) ||
      typeof item.storedPath !== "string" ||
      item.ref !== undefined ||
      passes(sieve, owner, documentGrant(owner, item, item.storedPath), record)
  };
}

/** The project or design folder record without the grants that may not arrive. */
export function sieveRecord(
  sieve: Sieve,
  owner: Owner,
  entry: Record<string, unknown>,
  record: boolean
): { next: Record<string, unknown>; changed: boolean } {
  const next = { ...entry };
  let changed = false;
  const working = isRecord(entry.workingFolder) ? entry.workingFolder : null;
  if (working && typeof working.path === "string") {
    const grant = ownedGrant(owner, "working-folder", working.path, working.label);
    if (!passes(sieve, owner, grant, record)) {
      delete next.workingFolder;
      changed = true;
    }
  }
  for (const [key, test] of Object.entries(listTests(sieve, owner, record))) {
    const list = entry[key];
    if (!Array.isArray(list)) continue;
    const kept = list.filter(test);
    if (kept.length === list.length) continue;
    next[key] = kept;
    changed = true;
  }
  return { next, changed };
}
