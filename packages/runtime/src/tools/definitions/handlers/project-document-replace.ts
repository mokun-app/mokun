/**
 * `save_project_document {path, replaces}`: the new content of a project
 * document Mokun saved itself, written over that document's file so the
 * project keeps one current version instead of two. A document the user added
 * (its library entry carries the user marker) stays read-only. The pre-image
 * is captured through the write plane, so /rewind restores it.
 */

import path from "node:path";
import { readFileSync } from "node:fs";

import { chatProjectLibraryRoot } from "../../../workspace/chat-session-layout.js";
import { hasUserAddedMarker } from "../../../chat/library-origin.js";
import {
  libraryFileSegments,
  readProjectDocuments,
  resolveLibraryDocument
} from "../../../chat/project-documents.js";
import { writeFileAtomic } from "../../../utils/atomic-write.js";
import type { HandlerWriteContext } from "./tool-write-context.js";
import { CheckpointRefusedError } from "./tool-write-context.js";

export interface ProjectDocumentReplaceResult {
  success: boolean;
  error?: string;
  /** Absolute path of the replaced document file. */
  abs?: string;
  name?: string;
}

function documentName(row: Record<string, unknown>): string {
  return typeof row.name === "string" ? row.name : typeof row.ref === "string" ? row.ref : "";
}

function sameName(a: string, b: string): boolean {
  return a.normalize("NFC").trim().toLowerCase() === b.normalize("NFC").trim().toLowerCase();
}

/** Replace the file of the project document named `replaces` with `sourcePath`'s bytes. */
export function replaceProjectDocument(input: {
  projectRoot: string;
  sourcePath: string;
  replaces: string;
  writeContext?: Pick<HandlerWriteContext, "beforeProjectDocumentReplace">;
}): ProjectDocumentReplaceResult {
  const documents = readProjectDocuments(input.projectRoot);
  const row = documents.find(
    (entry) => sameName(documentName(entry), input.replaces) || entry.ref === input.replaces
  );
  if (!row) {
    const names = documents.map(documentName).filter(Boolean);
    return {
      success: false,
      error: `No project document is called "${input.replaces}"${names.length ? ` — documents: ${names.map((name) => `"${name}"`).join(", ")}` : " — the project has none"}.`
    };
  }
  const name = documentName(row);
  const target = resolveLibraryDocument(input.projectRoot, row.ref);
  const segments = libraryFileSegments(row.ref);
  if (!target || !segments) {
    return { success: false, error: `The file of "${name}" is missing from the project's files.` };
  }
  if (hasUserAddedMarker(path.join(chatProjectLibraryRoot(input.projectRoot), segments[1]!))) {
    return {
      success: false,
      error: `"${name}" was added by the user and stays read-only. Save the new version without replaces and tell the user, or ask them to take "${name}" out of context first.`
    };
  }
  if (path.extname(target).toLowerCase() !== path.extname(input.sourcePath).toLowerCase()) {
    return {
      success: false,
      error: `"${name}" is a ${path.extname(target) || "file without extension"}; replace it with a file of the same type.`
    };
  }
  try {
    input.writeContext?.beforeProjectDocumentReplace(target);
  } catch (error) {
    if (error instanceof CheckpointRefusedError) return { success: false, error: error.message };
    throw error;
  }
  writeFileAtomic(target, readFileSync(input.sourcePath));
  return { success: true, abs: target, name };
}
