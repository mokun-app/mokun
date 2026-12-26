/**
 * Copies a chat made before Keep moved files: a library entry whose lineage
 * names a unit that still sits in the same project's chat. An identical pair is
 * one file twice — the chat's unit goes and the chat follows the library entry,
 * exactly as a keep would have left it; a pair that differs stays as it is and
 * is reported, so a client can show both. Explicit and idempotent; nothing runs
 * on its own.
 */

import fs from "node:fs";
import path from "node:path";

import { folderVersion, unitVersion } from "./design-unit-copy.js";
import { disconnectCopy } from "./artifact-copies-index.js";
import { readLineage, writeLineage } from "../tools/artifact/artifact-lineage.js";
import { readEntryLineages } from "../tools/artifact/artifact-lineage-entries.js";
import { keptLineage, loosePlan, moveTree, retargetCopies } from "./chat-keep.js";
import { recordKeptMoves } from "../workspace/chat-kept.js";
import { promotionUnit } from "./chat-files.js";
import {
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { isValidSessionId } from "../workspace/session-id.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** A library entry and the chat unit it was copied from. */
export interface LibraryCopyPair {
  sessionId: string;
  /** `artifacts/<folder>` (or `skill_output/<folder>`) of that chat; a loose page is `artifacts/<page>.html`. */
  unit: string;
  /** A folder unit, or a loose page with the files it references. */
  kind: "dir" | "file";
  /** `library/<name>`. */
  libraryRef: string;
  identical: boolean;
}

/** The copies of a project's library whose chat unit still exists, and whether the two trees are the same. */
export function findLibraryCopyPairs(projectRoot: string): LibraryCopyPair[] {
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  let names: string[];
  try {
    names = fs
      .readdirSync(libraryRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name);
  } catch (error) {
    noteSuppressedError("chat-keep-reconcile.list", error, "probe");
    return [];
  }
  const pairs: LibraryCopyPair[] = [];
  for (const name of names) {
    const entryDir = path.join(libraryRoot, name);
    const own = readEntryLineages(entryDir).find((entry) => entry.root === "")?.lineage;
    const { source } = own ?? {};
    if (!own || own.kept || own.target.kind !== "library") continue;
    if (source?.kind !== "chat" || !isValidSessionId(source.sessionId) || !source.ref) continue;
    if (promotionUnit(source.ref) !== source.ref) continue;
    const sessionRoot = chatSessionRoot(projectRoot, source.sessionId);
    const unitAbs = path.join(sessionRoot, ...source.ref.split("/"));
    try {
      const stat = fs.statSync(unitAbs);
      if (!stat.isDirectory() && !stat.isFile()) continue;
      pairs.push({
        sessionId: source.sessionId,
        unit: source.ref,
        kind: stat.isDirectory() ? "dir" : "file",
        libraryRef: `${CHAT_LIBRARY_DIR}/${name}`,
        identical: unitVersion(sessionRoot, source.ref).hash === folderVersion(entryDir).hash
      });
    } catch (error) {
      noteSuppressedError("chat-keep-reconcile.pair", error, "probe");
    }
  }
  return pairs;
}

/**
 * Merge one identical pair: the entry becomes a kept file of the chat and the
 * chat's unit is removed through `remove`. The record is written before the unit
 * goes, so a failure in between leaves the chat following the entry. A loose
 * page merges by the unit rules Keep uses (`loosePlan`): the page and the assets
 * only it needs go (the entry holds their copies), an asset another page of the
 * chat still references stays, and the page's sidecars move into the entry.
 */
export function mergeLibraryCopyPair(
  projectRoot: string,
  pair: LibraryCopyPair,
  remove: (target: string) => void = (target) => fs.rmSync(target, { recursive: true, force: true })
): void {
  const sessionRoot = chatSessionRoot(projectRoot, pair.sessionId);
  const unitAbs = path.join(sessionRoot, ...pair.unit.split("/"));
  const entryDir = path.join(projectRoot, ...pair.libraryRef.split("/"));
  const at = new Date().toISOString();
  if (pair.kind === "file") {
    mergeLoosePage({ projectRoot, sessionRoot, pair, unitAbs, entryDir, at }, remove);
    return;
  }
  const upstream = readLineage(unitAbs);
  disconnectCopy(entryDir);
  writeLineage(entryDir, keptLineage(pair.sessionId, pair.unit, pair.libraryRef, upstream, at));
  fs.rmSync(path.join(entryDir, ".mokun", "base"), { recursive: true, force: true });
  recordKeptMoves(sessionRoot, [{ from: pair.unit, to: pair.libraryRef, kind: "dir", at }]);
  retargetCopies(sessionRoot, pair.unit, projectRoot, pair.libraryRef);
  remove(unitAbs);
}

interface LoosePageMerge {
  projectRoot: string;
  sessionRoot: string;
  pair: LibraryCopyPair;
  unitAbs: string;
  entryDir: string;
  at: string;
}

function mergeLoosePage(
  { projectRoot, sessionRoot, pair, unitAbs, entryDir, at }: LoosePageMerge,
  remove: (target: string) => void
): void {
  const plan = loosePlan(pair.unit, unitAbs, entryDir, pair.libraryRef, at);
  disconnectCopy(entryDir);
  writeLineage(entryDir, keptLineage(pair.sessionId, pair.unit, pair.libraryRef, null, at));
  fs.rmSync(path.join(entryDir, ".mokun", "base"), { recursive: true, force: true });
  recordKeptMoves(sessionRoot, plan.moves);
  retargetCopies(
    sessionRoot,
    pair.unit,
    projectRoot,
    `${pair.libraryRef}/${path.basename(unitAbs)}`
  );
  const entryMeta = path.join(entryDir, ".mokun");
  for (const [from, to] of plan.steps) {
    const sidecar = !path.relative(entryMeta, to).startsWith("..");
    if (sidecar && !fs.existsSync(to)) moveTree(from, to);
    else remove(from);
  }
}
