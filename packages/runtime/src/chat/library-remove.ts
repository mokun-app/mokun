/**
 * Deleting a project library entry and giving it back: the entry moves into
 * the project's recently-deleted store (`library-deleted.ts`) and comes out of
 * it at its old ref (or `-N` when the name was taken since), with the keeping
 * chat's redirect when that chat still exists.
 */

import fs from "node:fs";
import path from "node:path";

import { readLineage, writeLineage } from "../tools/artifact/artifact-lineage.js";
import { readEntryLineages } from "../tools/artifact/artifact-lineage-entries.js";
import { assertRealContainment, libraryNameFor, resolveChatFileRef } from "./chat-files.js";
import { moveTree } from "./chat-keep.js";
import { pruneKeptMoves, readKeptMoves, recordKeptMoves } from "../workspace/chat-kept.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";
import {
  deletedEntryFiles,
  deletedEntryRoot,
  readDeletedFile,
  stashLibraryEntry,
  type DeletedFileRecord
} from "./library-deleted.js";
import { hasUserAddedMarker, libraryOriginOf } from "./library-origin.js";
import { dropDocumentRefs } from "./project-documents.js";
import { isValidSessionId } from "../workspace/session-id.js";

/** Moves one entry; a recorded move (checkpoint) or the plain one. */
type EntryMover = (from: string, to: string) => void;

/**
 * Delete a library entry (its whole top-level folder). It is not erased: it moves
 * into the project's recently-deleted store through `move` (the chat's
 * checkpoint move where there is one, so a rewind still brings it back). The
 * chat that kept it forgets its redirect; the record keeps those rows.
 */
export function removeChatLibraryEntry(
  projectRoot: string,
  sessionId: string,
  requested: string,
  move: EntryMover = moveTree
): DeletedFileRecord {
  const file = resolveChatFileRef(projectRoot, sessionId, requested);
  if (file.area !== "library") throw new Error("Only project library entries can be removed");
  const top = file.ref.split("/")[1];
  if (!top) throw new Error("Name a library entry, not the library itself");
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  const target = path.join(libraryRoot, top);
  assertRealContainment(libraryRoot, target);
  const lineage = readEntryLineages(target).find((entry) => entry.root === "")?.lineage ?? null;
  const keeper = lineage?.kept ? lineage.source.sessionId : undefined;
  const keptBy = keeper && isValidSessionId(keeper) ? keeper : undefined;
  const keptMoves = keptBy
    ? readKeptMoves(chatSessionRoot(projectRoot, keptBy)).filter(
        (row) => row.to.split("/")[1] === top
      )
    : [];
  const record = stashLibraryEntry({
    projectRoot,
    entryDir: target,
    name: top,
    facts: {
      origin: libraryOriginOf({
        ref: `library/${top}`,
        lineage,
        userAdded: hasUserAddedMarker(target)
      }),
      keptBy,
      keptMoves
    },
    move
  });
  if (keptBy) {
    pruneKeptMoves(chatSessionRoot(projectRoot, keptBy), (row) => row.to.split("/")[1] === top);
  }
  dropDocumentRefs(projectRoot, `library/${top}/`);
  return record;
}

/** Where a restored entry now sits. */
export interface RestoredEntry {
  ref: string;
  abs: string;
  /** The name was taken since the delete. */
  renamed: boolean;
  /** The keeping chat follows the entry again. */
  redirected: boolean;
}

/** Put a deleted entry back at its old ref (`-N` when taken) and restore the keeping chat's redirect. */
export function restoreDeletedLibraryEntry(
  projectRoot: string,
  id: string,
  move: EntryMover = moveTree
): RestoredEntry {
  const record = readDeletedFile(projectRoot, id);
  const files = deletedEntryFiles(projectRoot, id);
  if (!record || !files) throw new Error("That deleted file is no longer available");
  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  fs.mkdirSync(libraryRoot, { recursive: true });
  const { name } = libraryNameFor(libraryRoot, record.name, () => false);
  const abs = path.join(libraryRoot, name);
  const ref = `library/${name}`;
  move(files, abs);
  const root = deletedEntryRoot(projectRoot, id);
  if (root) fs.rmSync(root, { recursive: true, force: true });
  const renamed = name !== record.name;
  const lineage = renamed ? readLineage(abs) : null;
  if (lineage?.target.kind === "library") {
    writeLineage(abs, { ...lineage, target: { ...lineage.target, ref } });
  }
  return { ref, abs, renamed, redirected: restoreRedirect(projectRoot, record, name) };
}

/** The keeping chat's kept rows again, aimed at the restored name; false when that chat is gone. */
function restoreRedirect(projectRoot: string, record: DeletedFileRecord, name: string): boolean {
  const { keptBy, keptMoves } = record;
  if (!keptBy || !isValidSessionId(keptBy) || !keptMoves?.length) return false;
  const sessionRoot = chatSessionRoot(projectRoot, keptBy);
  if (!fs.existsSync(sessionRoot)) return false;
  recordKeptMoves(
    sessionRoot,
    keptMoves.map((row) => ({
      ...row,
      to: ["library", name, ...row.to.split("/").slice(2)].join("/")
    }))
  );
  return true;
}
