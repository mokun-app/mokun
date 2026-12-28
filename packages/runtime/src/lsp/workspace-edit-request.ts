/**
 * Requests a server answers with a `WorkspaceEdit` (rename a symbol, move a
 * file): asked so that every position in the answer fits the text on disk.
 */

import path from "node:path";

import { workspaceEditTexts } from "./protocol-results.js";
import { MAX_SYNCED_DOCUMENTS, type SyncedDocuments } from "./synced-documents.js";
import { readDecodedText } from "../utils/text-file-codec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface EditAnswer {
  answer: unknown;
  /** The texts the server held when it answered, by resolved path. */
  heldTexts: Map<string, string>;
}

/**
 * A server may answer for a file it was never sent from its own, older read
 * of it. Sending those files and asking again makes the positions fit what is
 * on disk. False when there is nothing to send, or too much to hold open.
 */
async function openEditedDocuments(answer: unknown, documents: SyncedDocuments): Promise<boolean> {
  const parsed = workspaceEditTexts(answer);
  if (parsed.fileOperation) return false;
  const held = documents.snapshot();
  const unheld = [...new Set(parsed.edits.map((edit) => path.resolve(edit.filePath)))].filter(
    (filePath) => !held.has(filePath)
  );
  if (unheld.length === 0 || unheld.length > MAX_SYNCED_DOCUMENTS) return false;
  for (const filePath of unheld) {
    try {
      documents.sync(filePath, await readDecodedText(filePath));
    } catch (error) {
      // The write check refuses a file whose text cannot be read.
      noteSuppressedError("workspace-edit-request.openEditedDocuments", error, "probe");
    }
  }
  return true;
}

export async function requestWorkspaceEdit(
  documents: SyncedDocuments,
  send: () => Promise<unknown>
): Promise<EditAnswer> {
  const ask = async (): Promise<EditAnswer> => {
    // Taken as the request goes out: a later sync does not change this answer.
    const heldTexts = documents.snapshot();
    return { answer: await send(), heldTexts };
  };
  const first = await ask();
  return (await openEditedDocuments(first.answer, documents)) ? ask() : first;
}
