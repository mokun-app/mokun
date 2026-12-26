/**
 * Keep — move a chat's deliverable into the project library, where every chat
 * of the project reaches it, and leave the chat a record (`chat-kept.ts`) so it
 * keeps working on the file under the path it knew. The unit's `.mokun/`
 * (manifest, versions, comment pins) travels with it; the three-way-merge base
 * of a unit that was itself a copy does not (the entry has no source to merge
 * with), while that unit's own provenance stays as `lineage.upstream`.
 */

import fs from "node:fs";
import path from "node:path";

import { looseArtifactFiles } from "../tools/artifact/artifact-loose-files.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { loadCopiesIndex, recordCopy } from "./artifact-copies-index.js";
import {
  LINEAGE_FILE,
  readLineage,
  writeLineage,
  type Lineage
} from "../tools/artifact/artifact-lineage.js";
import { keptLocation, recordKeptMoves, type KeptMove } from "../workspace/chat-kept.js";
import { libraryNameFor, promotionUnit, resolveChatFileRef } from "./chat-files.js";
import {
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";

/** Moves one file or folder; a recorded move (checkpoint) or the plain one. */
export type KeepMover = (from: string, to: string) => void;

export interface KeepResult {
  /** The ref the file had in the chat. */
  oldRef: string;
  /** Where it is now (`library/<name>/…`). */
  newRef: string;
  abs: string;
  name: string;
}

const HTML_PAGE = /\.html?$/i;
const MOKUN_DIR = ".mokun";

/** Rename, or copy then remove when the two sides are on different volumes; a failure leaves `from` whole. */
export function moveTree(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
  }
  const staging = `${to}.keep-${process.pid}-${Date.now()}`;
  try {
    fs.cpSync(from, staging, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
    fs.renameSync(staging, to);
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(from, { recursive: true, force: true });
}

/** The `.mokun/` entries of the file `abs` (manifest, versions, specs, pins). */
function sidecarsOf(abs: string): string[] {
  const meta = path.join(path.dirname(abs), MOKUN_DIR);
  const name = path.basename(abs);
  const found: string[] = [];
  for (const sub of ["", "versions", "specs"]) {
    const dir = sub ? path.join(meta, sub) : meta;
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        noteSuppressedError("chat-keep.sidecars", error, "probe");
      }
    }
    for (const entry of names) {
      if (entry === name || entry.startsWith(`${name}.`)) found.push(path.join(dir, entry));
    }
  }
  return found;
}

/** Files a loose page needs that another page of the same folder needs too: the keep copies them. */
function neededByOtherPages(base: string, pageName: string): Set<string> {
  const shared = new Set<string>();
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isFile() || !HTML_PAGE.test(entry.name) || entry.name === pageName) continue;
    for (const file of looseArtifactFiles(path.join(base, entry.name), base)) shared.add(file);
  }
  return shared;
}

export interface KeepPlan {
  /** `[from, to]` moves in order. */
  steps: Array<[string, string]>;
  /** Files copied (shared with a page that stays). */
  copies: Array<[string, string]>;
  moves: KeptMove[];
}

function folderPlan(unit: string, unitAbs: string, entryDir: string, entryRef: string, at: string) {
  return {
    steps: [[unitAbs, entryDir]],
    copies: [],
    moves: [{ from: unit, to: entryRef, kind: "dir", at }]
  } satisfies KeepPlan;
}

/** A loose page: the page, its assets and their sidecars go to the new entry's root, each at the path it is referenced by. */
export function loosePlan(
  unit: string,
  unitAbs: string,
  entryDir: string,
  entryRef: string,
  at: string
) {
  const base = path.dirname(unitAbs);
  const area = unit.split("/")[0]!;
  const realBase = fs.realpathSync(base);
  const realPage = fs.realpathSync(unitAbs);
  const shared = neededByOtherPages(base, path.basename(unitAbs));
  const plan: KeepPlan = { steps: [], copies: [], moves: [] };
  for (const file of looseArtifactFiles(unitAbs, base)) {
    const rel = path.relative(realBase, file).split(path.sep).join("/");
    const dest = path.join(entryDir, ...rel.split("/"));
    if (shared.has(file) && file !== realPage) {
      plan.copies.push([file, dest]);
      continue;
    }
    plan.steps.push([file, dest]);
    plan.moves.push({ from: `${area}/${rel}`, to: `${entryRef}/${rel}`, kind: "file", at });
    for (const sidecar of sidecarsOf(file)) {
      plan.steps.push([
        sidecar,
        path.join(
          entryDir,
          MOKUN_DIR,
          path.relative(path.join(path.dirname(file), MOKUN_DIR), sidecar)
        )
      ]);
    }
  }
  return plan;
}

/** Undo `done` (a failed keep) in reverse; what cannot move back is reported in the thrown error. */
function rollBack(done: ReadonlyArray<[string, string]>, mover: KeepMover): string[] {
  const stuck: string[] = [];
  for (const [from, to] of [...done].reverse()) {
    try {
      mover(to, from);
    } catch (error) {
      stuck.push(`${to}: ${unknownErrorMessage(error)}`);
    }
  }
  return stuck;
}

/** The lineage a kept entry carries: the chat unit it was made in, never a base, and what the unit was copied from. */
export function keptLineage(
  sessionId: string,
  unit: string,
  entryRef: string,
  upstream: Lineage | null,
  at: string
): Lineage {
  return {
    source: { kind: "chat", sessionId, ref: unit },
    target: { kind: "library", ref: entryRef },
    at,
    kept: true,
    ...(upstream && !upstream.kept ? { upstream: upstream.source } : {})
  };
}

/** The unit's own lineage as it was before a failed keep rewrote it. */
function restoreUnitLineage(unitAbs: string, upstream: Lineage | null): void {
  if (!fs.existsSync(unitAbs)) return;
  if (upstream) writeLineage(unitAbs, upstream);
  else fs.rmSync(path.join(unitAbs, LINEAGE_FILE), { force: true });
}

/** Copies of the unit (Design hand-offs of it) keep finding their source: it now sits in the library. */
export function retargetCopies(
  sessionRoot: string,
  unit: string,
  projectRoot: string,
  newUnit: string
): void {
  try {
    for (const record of loadCopiesIndex().ofSource(path.resolve(sessionRoot), unit)) {
      recordCopy({ ...record, sourceRoot: path.resolve(projectRoot), unit: newUnit });
    }
  } catch (error) {
    noteSuppressedError("chat-keep.retarget-copies", error, "best-effort");
  }
}

/**
 * Keep the deliverable `requested` of chat `sessionId`: its unit (the folder
 * under `artifacts/` or `skill_output/`, or a loose page with its assets)
 * moves to a new `library/<name>` and the chat's record follows it. A failure
 * leaves the chat's files as they were.
 */
export function keepChatArtifact(
  projectRoot: string,
  sessionId: string,
  requested: string,
  options: { move?: KeepMover } = {}
): KeepResult {
  const mover = options.move ?? moveTree;
  const file = resolveChatFileRef(projectRoot, sessionId, requested);
  const unit = file.area === "session" ? promotionUnit(file.ref) : null;
  if (!unit)
    throw new Error("Only files under artifacts/ or skill_output/ can be saved to the project");
  const sessionRoot = chatSessionRoot(projectRoot, sessionId);
  const unitAbs = path.join(sessionRoot, ...unit.split("/"));
  if (!fs.existsSync(unitAbs)) throw new Error(`${unit} does not exist`);
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  fs.mkdirSync(libraryRoot, { recursive: true });

  const isFolder = fs.statSync(unitAbs).isDirectory();
  const wanted = isFolder ? path.basename(unitAbs) : path.parse(unitAbs).name;
  const { name } = libraryNameFor(libraryRoot, wanted, () => false);
  const entryDir = path.join(libraryRoot, name);
  const entryRef = `${CHAT_LIBRARY_DIR}/${name}`;
  const at = new Date().toISOString();
  const plan = (isFolder ? folderPlan : loosePlan)(unit, unitAbs, entryDir, entryRef, at);
  if (plan.steps.length === 0)
    throw new Error(`${unit} cannot be saved to the project (too large or unreadable)`);
  const upstream = isFolder ? readLineage(unitAbs) : null;

  const done: Array<[string, string]> = [];
  try {
    for (const [from, to] of plan.copies) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to);
    }
    for (const step of plan.steps) {
      mover(step[0], step[1]);
      done.push(step);
    }
    writeLineage(entryDir, keptLineage(sessionId, unit, entryRef, upstream, at));
    recordKeptMoves(sessionRoot, plan.moves);
  } catch (error) {
    const stuck = rollBack(done, mover);
    if (isFolder) restoreUnitLineage(unitAbs, upstream);
    else fs.rmSync(entryDir, { recursive: true, force: true });
    const suffix = stuck.length > 0 ? ` (not moved back: ${stuck.join("; ")})` : "";
    throw new Error(`${unknownErrorMessage(error)}${suffix}`);
  }
  fs.rmSync(path.join(entryDir, MOKUN_DIR, "base"), { recursive: true, force: true });
  retargetCopies(
    sessionRoot,
    unit,
    projectRoot,
    isFolder ? entryRef : `${entryRef}/${path.basename(unitAbs)}`
  );

  const kept = keptLocation(sessionRoot, file.ref);
  const newRef = kept?.ref ?? entryRef;
  return { oldRef: file.ref, newRef, abs: kept?.abs ?? entryDir, name };
}
