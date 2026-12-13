/**
 * Kept files — what a chat moved into the project library ("Keep") and the one
 * lookup that lets the chat keep working on it under the path it knew.
 *
 * A keep moves a unit (`artifacts/<folder>`, or a loose page with its assets)
 * to `library/<name>`; the move is recorded in `chats/<sessionId>/.mokun/kept.json`
 * by the user action, never rebuilt from disk. `keptLocation` is the single
 * reader: the artifact resolver, the workspace read / write targets and the
 * chat file ref resolver ask it where an old chat path went. A record whose
 * target is gone (the kept file was deleted) is ignored and pruned.
 */

import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";
import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_SKILL_OUTPUT_DIR,
  chatKeptRecordPath,
  chatSessionProjectRoot
} from "./chat-session-layout.js";

/** One moved path: a folder unit (`dir`: everything under it moved along) or a single file. */
export interface KeptMove {
  /** Chat-relative origin (`artifacts/<unit>` / `skill_output/<unit>` / a loose file). */
  from: string;
  /** Project-relative destination (`library/<name>[/…]`). */
  to: string;
  kind: "dir" | "file";
  /** ISO time of the keep. */
  at: string;
}

/** Where an old chat path went. */
export interface KeptLocation {
  /** `library/…`, relative to the project. */
  ref: string;
  abs: string;
  /** The folder holding the moved unit (a file's own folder for a single file); the lookup found it present. */
  root: string;
  move: KeptMove;
}

const FROM_AREAS: readonly string[] = [CHAT_ARTIFACTS_DIR, CHAT_SKILL_OUTPUT_DIR];

function cleanSegments(value: unknown): string[] | null {
  if (typeof value !== "string") return null;
  const segments = value.split("/");
  return segments.length > 0 && segments.every((segment) => segment && !/^\.{1,2}$/.test(segment))
    ? segments
    : null;
}

/** A move row read from a record; null when malformed (or aimed outside the library). */
export function normalizeKeptMove(raw: unknown): KeptMove | null {
  if (!isRecord(raw)) return null;
  const from = cleanSegments(raw.from);
  const to = cleanSegments(raw.to);
  const kind = raw.kind === "dir" || raw.kind === "file" ? raw.kind : null;
  if (!from || !to || !kind || !FROM_AREAS.includes(from[0]!) || to[0] !== CHAT_LIBRARY_DIR) {
    return null;
  }
  if (from.length < 2 || to.length < 2) return null;
  return {
    from: from.join("/"),
    to: to.join("/"),
    kind,
    at: typeof raw.at === "string" ? raw.at : ""
  };
}

/** The moves a chat recorded; unreadable or malformed rows are left out. */
export function readKeptMoves(sessionRoot: string): KeptMove[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(chatKeptRecordPath(sessionRoot), "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("chat-kept.read", error, "probe");
    }
    return [];
  }
  const rows = isRecord(raw) && Array.isArray(raw.moves) ? raw.moves : [];
  return rows.flatMap((row) => {
    const move = normalizeKeptMove(row);
    return move ? [move] : [];
  });
}

function writeKeptMoves(sessionRoot: string, moves: readonly KeptMove[]): void {
  const file = chatKeptRecordPath(sessionRoot);
  if (moves.length === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  openHarnessOwnedDirSync(sessionRoot, ".mokun");
  writeFileAtomic(file, JSON.stringify({ version: 1, moves }, null, 2));
}

/** Record moves; a later keep of the same origin replaces the earlier row. */
export function recordKeptMoves(sessionRoot: string, added: readonly KeptMove[]): void {
  const origins = new Set(added.map((move) => move.from));
  writeKeptMoves(sessionRoot, [
    ...readKeptMoves(sessionRoot).filter((move) => !origins.has(move.from)),
    ...added
  ]);
}

/** Drop the rows `drop` names (the kept file was deleted or moved back). */
export function pruneKeptMoves(sessionRoot: string, drop: (move: KeptMove) => boolean): void {
  const moves = readKeptMoves(sessionRoot);
  const kept = moves.filter((move) => !drop(move));
  if (kept.length === moves.length) return;
  try {
    writeKeptMoves(sessionRoot, kept);
  } catch (error) {
    noteSuppressedError("chat-kept.prune", error, "best-effort");
  }
}

/**
 * Forget every record of a chat. A chat that moves to another project can no
 * longer reach the library it kept files in (a grant it does not have), and a
 * stale row would point at whatever entry shares the name over there.
 */
export function dropKeptMoves(sessionRoot: string): void {
  fs.rmSync(chatKeptRecordPath(sessionRoot), { force: true });
}

/** Absolute destination of a move. */
export function keptTargetAbs(projectRoot: string, move: KeptMove): string {
  return path.join(path.resolve(projectRoot), ...move.to.split("/"));
}

/** The chat-relative ref of `candidate` (a ref or an absolute path inside the chat); null for any other path. */
function chatRelative(sessionRoot: string, candidate: string): string | null {
  const raw = candidate.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!path.isAbsolute(raw) && !/^[a-zA-Z]:\//.test(raw)) return raw;
  const rel = path.relative(path.resolve(sessionRoot), path.resolve(raw));
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel)
    ? rel.split(path.sep).join("/")
    : null;
}

/**
 * Where the old chat path `requested` went, or null when nothing was kept
 * there (or the kept file is gone). The only reader of the record.
 */
export function keptLocation(sessionRoot: string, requested: string): KeptLocation | null {
  const projectRoot = chatSessionProjectRoot(sessionRoot);
  if (!projectRoot) return null;
  const moves = readKeptMoves(sessionRoot);
  if (moves.length === 0) return null;
  const ref = chatRelative(sessionRoot, requested);
  if (!ref) return null;
  const gone: KeptMove[] = [];
  let found: KeptLocation | null = null;
  for (const move of moves) {
    const inside =
      move.kind === "dir"
        ? ref === move.from || ref.startsWith(`${move.from}/`)
        : ref === move.from;
    if (!inside) continue;
    const moved = keptTargetAbs(projectRoot, move);
    if (!fs.existsSync(moved)) {
      gone.push(move);
      continue;
    }
    const target = `${move.to}${ref.slice(move.from.length)}`;
    found = {
      ref: target,
      abs: path.join(path.resolve(projectRoot), ...target.split("/")),
      root: move.kind === "dir" ? moved : path.dirname(moved),
      move
    };
    break;
  }
  if (gone.length > 0) {
    const origins = new Set(gone.map((move) => move.from));
    pruneKeptMoves(sessionRoot, (move) => origins.has(move.from));
  }
  return found;
}

/** The chat-relative ref a library file had before this chat kept it; null when it was not kept by it. */
export function keptOriginOf(moves: readonly KeptMove[], libraryRef: string): string | null {
  for (const move of moves) {
    if (move.kind === "dir" && libraryRef.startsWith(`${move.to}/`)) {
      return `${move.from}${libraryRef.slice(move.to.length)}`;
    }
    if (move.kind === "file" && libraryRef === move.to) return move.from;
  }
  return null;
}

/** What the chat kept and still finds in the library: its old ref and the file's absolute place. */
export function listKeptFiles(sessionRoot: string): Array<{ from: string; abs: string }> {
  const projectRoot = chatSessionProjectRoot(sessionRoot);
  if (!projectRoot) return [];
  return readKeptMoves(sessionRoot).flatMap((move) => {
    const abs = keptTargetAbs(projectRoot, move);
    return fs.existsSync(abs)
      ? [{ from: move.kind === "dir" ? `${move.from}/` : move.from, abs }]
      : [];
  });
}

/** Where a checkpoint entry path of the chat is restored to when the chat has kept that unit since: the kept file's place and the folder bounding it. */
export function keptRestoreTarget(
  sessionRoot: string,
  entryPath: string
): { abs: string; root: string } | null {
  const kept = path.isAbsolute(entryPath) ? null : keptLocation(sessionRoot, entryPath);
  return kept ? { abs: kept.abs, root: kept.root } : null;
}
