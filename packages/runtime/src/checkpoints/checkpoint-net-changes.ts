/**
 * What a run left behind, file by file: its pre-images against the disk. The
 * write steps of a turn cannot say it: a command changes files no step names,
 * and a file edited five times or written and deleted again is one change or none.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type * as Diff from "diff";

import type { RunNetChange, RunNetChanges } from "../contracts/run-net-changes.js";
import { loadOnce } from "../utils/load-once.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { firstEntries, holdsPreImage } from "./checkpoint-before-state.js";
import { lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import type { RestoreSpace } from "./checkpoint-restore.js";
import type { CheckpointManifest } from "./checkpoint-types.js";

const requireOwn = createRequire(import.meta.url);
const diffLibrary = loadOnce(() => requireOwn("diff") as typeof Diff);

/** A larger file keeps the counts of its write steps. @provenance cap */
const MAX_COUNTED_BYTES = 2 * 1024 * 1024;
/** Longest the count may hold up the end of a run; files past it are listed without one. @provenance cap */
const COUNT_BUDGET_MS = 1000;

type NetCount = Omit<RunNetChange, "path">;

/** The text at `abs`; "" when nothing is there, null for what is not counted in lines. */
function textAt(abs: string): string | null {
  const stat = lstatOrNull(abs);
  if (!stat) return "";
  if (!stat.isFile() || stat.size > MAX_COUNTED_BYTES) return null;
  const bytes = readFileSync(abs);
  return bytes.includes(0) ? null : bytes.toString("utf8");
}

/** Where the entry's pre-image lies in the run; null for a folder, a link, a move and one not kept. */
function preImagePath(entry: CheckpointFileEntry, space: RestoreSpace): string | null {
  if ((entry.kind ?? "file") !== "file") return null;
  if (entry.snapshot) return path.join(space.runDir, entry.snapshot);
  return entry.trash ? path.join(space.runDir, "trash", entry.trash) : null;
}

function countLines(before: string, after: string, timeout: number): NetCount {
  const parts = diffLibrary().diffLines(before, after, { timeout });
  if (!parts) return {};
  const sum = (key: "added" | "removed") =>
    parts.reduce((lines, part) => lines + (part[key] ? part.count : 0), 0);
  return { additions: sum("added"), deletions: sum("removed") };
}

function netChange(
  entry: CheckpointFileEntry,
  space: RestoreSpace,
  cache: FingerprintCache,
  deadline: number
): NetCount {
  if (holdsPreImage(space, entry, cache)) return { unchanged: true };
  const pre = entry.existed ? preImagePath(entry, space) : undefined;
  const timeout = deadline - Date.now();
  if (pre === null || timeout <= 0) return {};
  try {
    const before = pre === undefined ? "" : textAt(pre);
    const after = textAt(space.toAbs(entry.relPath));
    if (before === null || after === null) return {};
    // Deleted and written again as it was.
    if (before !== "" && before === after) return { unchanged: true };
    return countLines(before, after, timeout);
  } catch (error) {
    noteSuppressedError("checkpoint-net-changes.netChange", error, "best-effort");
    return {};
  }
}

/** A file of its own: the ends of a move and a folder are told by their step. */
function isPlainFile(entry: CheckpointFileEntry): boolean {
  return entry.kind !== "dir" && !entry.movedTo && !entry.group;
}

/** Git brought the file as it is now; the steps that name a path say what the run did there. */
function isBrought(
  entry: CheckpointFileEntry,
  space: RestoreSpace,
  cache: FingerprintCache
): boolean {
  if (!entry.broughtByGit || !entry.shellWrite) return false;
  return fingerprintMatches(entry.shellWrite, space.toAbs(entry.relPath), cache);
}

/** `listed`: the paths the turn's steps name, each answered under the name it was asked by. */
export function runNetChanges(
  manifest: CheckpointManifest,
  space: RestoreSpace,
  paths: Pick<CheckpointPathSpace, "locate">,
  listed: readonly string[]
): RunNetChanges {
  const cache = new FingerprintCache();
  const deadline = Date.now() + COUNT_BUDGET_MS;
  const waiting = firstEntries(manifest, space);
  const named: RunNetChange[] = [];
  for (const asked of listed) {
    const located = paths.locate(asked, manifest.roots ?? []);
    // A folder the run turned into a link out of the project still holds the entry under its old name.
    const key = space.keyOf(located.status === "tracked" ? located.entryPath : asked);
    const entry = waiting.get(key);
    if (!entry) continue;
    waiting.delete(key);
    named.push({ path: asked, ...netChange(entry, space, cache, deadline) });
  }
  const others = [...waiting.values()]
    .filter((entry) => isPlainFile(entry) && !isBrought(entry, space, cache))
    .map((entry) => ({ path: entry.relPath, ...netChange(entry, space, cache, deadline) }))
    .filter((change) => !change.unchanged);
  return { named, others };
}
