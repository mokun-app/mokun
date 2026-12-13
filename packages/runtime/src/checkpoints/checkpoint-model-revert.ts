/**
 * Model-facing, conflict-checked revert of the active submit (`workspace_revert`).
 *
 * Validation is complete before any mutation: the requested subjects expand
 * through the shared closure (a move reverts as a unit), every entry must
 * still match its agent-owned post-write fingerprint (user/external edits are
 * never overwritten), and sensitive paths are refused PER ENTRY — a directory
 * subject cannot smuggle `config/.env` back.
 */

import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { isEntryRestorable, lstatOrNull, type CheckpointFileEntry } from "./checkpoint-entry.js";
import { FingerprintCache, fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import type { RevertTransactionResult } from "./checkpoint-types.js";
import {
  resolveSubjectClosure,
  restoreEntriesInOrder,
  type RestoreSpace
} from "./checkpoint-restore.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

const SENSITIVE_REVERT_PATH_RE =
  /(^|\/)(?:\.env(?:\.|$)|\.ssh(?:\/|$)|credentials?(?:\.|\/|$)|secrets?(?:\.|\/|$))/iu;

export function isSensitiveRevertPath(entryPath: string): boolean {
  return SENSITIVE_REVERT_PATH_RE.test(entryPath.split(path.sep).join("/"));
}

/** The fields every `workspace_revert` answer carries, success or not. */
export interface RevertResultBase {
  runId: string;
  cause: string;
  remainingFiles: number;
  attemptsRemaining: number;
}

export function revertFailure(
  base: RevertResultBase,
  error: string,
  conflicts: string[] = []
): RevertTransactionResult {
  return { ...base, success: false, restored: [], deleted: [], writtenPaths: [], conflicts, error };
}

export function revertSuccess(
  base: RevertResultBase,
  outcome: { restored: string[]; deleted: string[] }
): RevertTransactionResult {
  const { restored, deleted } = outcome;
  return {
    ...base,
    success: true,
    restored,
    deleted,
    writtenPaths: [...restored, ...deleted],
    conflicts: []
  };
}

export type ModelRevertOutcome =
  | { ok: true; restored: string[]; deleted: string[]; consumed: Set<CheckpointFileEntry> }
  | { ok: false; error: string; conflicts: string[] };

export function commitModelRevert(input: {
  files: readonly CheckpointFileEntry[];
  /** Requested subjects already in entry form; unlocatable ones come in `preConflicts`. */
  subjects: readonly string[];
  preConflicts: readonly string[];
  space: RestoreSpace;
}): ModelRevertOutcome {
  const conflicts = [...input.preConflicts];
  const cache = new FingerprintCache();
  const planned = new Set<CheckpointFileEntry>();
  for (const subject of input.subjects) {
    const entries = resolveSubjectClosure(input.files, [subject], (entryPath) =>
      input.space.keyOf(entryPath)
    );
    if (entries.length === 0) {
      conflicts.push(`${subject}: no agent-owned post-write fingerprint`);
      continue;
    }
    for (const entry of entries) {
      if (planned.has(entry)) continue;
      // Judge the path below its root — never the directories the workspace lives in.
      const rootRelative = path.isAbsolute(entry.relPath)
        ? path.relative(input.space.rootOf(entry.relPath), entry.relPath)
        : entry.relPath;
      if (isSensitiveRevertPath(rootRelative)) {
        conflicts.push(`${entry.relPath}: path is outside the authorized revert boundary`);
        continue;
      }
      if (!entry.postWrite) {
        conflicts.push(`${entry.relPath}: no agent-owned post-write fingerprint`);
        continue;
      }
      let entryAbs: string;
      try {
        entryAbs = input.space.toAbs(entry.relPath);
      } catch (error) {
        conflicts.push(`${entry.relPath}: ${unknownErrorMessage(error, "refused")}`);
        continue;
      }
      if (!fingerprintMatches(entry.postWrite, entryAbs, cache)) {
        conflicts.push(
          `${entry.relPath}: current bytes differ from the agent-owned post-write state`
        );
        continue;
      }
      if (!isEntryRestorable(entry)) {
        conflicts.push(`${entry.relPath}: pre-image was not captured (too large or unreadable)`);
        continue;
      }
      planned.add(entry);
    }
  }
  if (conflicts.length > 0) {
    return { ok: false, error: "Revert validation failed; no files changed.", conflicts };
  }

  const selected = input.files.filter((entry) => planned.has(entry));
  // Current bytes of plain files, for best-effort rollback of a failed commit.
  const current = new Map<CheckpointFileEntry, Buffer | null>();
  for (const entry of selected) {
    const abs = input.space.toAbs(entry.relPath);
    current.set(entry, lstatOrNull(abs)?.isFile() ? readFileSync(abs) : null);
  }
  const { outcomes, failures } = restoreEntriesInOrder(input.space, selected, {
    atomic: true,
    stopOnError: true
  });
  if (failures.length > 0) {
    for (const entry of [...outcomes.keys()]) {
      try {
        const abs = input.space.toAbs(entry.relPath);
        const bytes = current.get(entry) ?? null;
        // Directory/link/relocation entries are best-effort here; file bytes are exact.
        if (bytes === null) {
          if ((entry.kind ?? "file") === "file" && !entry.trash && existsSync(abs)) unlinkSync(abs);
        } else {
          mkdirSync(path.dirname(abs), { recursive: true });
          writeFileSync(abs, bytes);
        }
      } catch (rollbackError) {
        console.warn("[checkpoint] revert rollback failed:", rollbackError);
      }
    }
    return { ok: false, error: failures[0]!.message, conflicts: [] };
  }
  return {
    ok: true,
    restored: selected.filter((e) => outcomes.get(e) === "restored").map((e) => e.relPath),
    deleted: selected.filter((e) => outcomes.get(e) === "deleted").map((e) => e.relPath),
    consumed: planned
  };
}

/**
 * The entry-form subjects a model revert request names: the last write
 * transaction, explicit paths, or every file of the run. Paths outside the
 * authorized boundary come back as `preConflicts`.
 */
export function resolveRevertSubjects(input: {
  files: readonly CheckpointFileEntry[];
  roots: readonly string[];
  request: { paths?: string[]; lastTransaction?: boolean };
  lastTransactionPaths: readonly string[];
  lastWriteRelPath: string | undefined;
  paths: CheckpointPathSpace;
}): { subjects: string[]; preConflicts: string[] } | { error: string } {
  const { request } = input;
  const requestedPaths = request.lastTransaction
    ? input.lastTransactionPaths.length > 0
      ? input.lastTransactionPaths
      : input.lastWriteRelPath
        ? [input.lastWriteRelPath]
        : []
    : request.paths && request.paths.length > 0
      ? request.paths
      : input.files.map((entry) => entry.relPath);
  const unique = Array.from(new Set(requestedPaths.map((p) => p.trim()).filter(Boolean)));
  if (unique.length === 0) return { error: "No agent-owned paths are available to revert." };

  const subjects: string[] = [];
  const preConflicts: string[] = [];
  for (const requested of unique) {
    const located = input.paths.locate(requested, input.roots);
    if (located.status !== "tracked") {
      preConflicts.push(`${requested}: path is outside the authorized revert boundary`);
    } else {
      subjects.push(located.entryPath);
    }
  }
  return { subjects, preConflicts };
}
