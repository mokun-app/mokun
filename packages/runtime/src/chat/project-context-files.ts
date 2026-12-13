/**
 * Adding a file to a project as a document: it joins the project's files
 * (`library-add.ts`, a new `library/<name>/` entry) and is marked In context
 * (`project-documents.ts`). The one path of the host's attach and the agent's
 * `save_project_document` for a file that is not in the library yet.
 */

import fs from "node:fs";

import {
  MAX_PROJECT_DOCUMENTS,
  readProjectDocuments,
  setFileInContext
} from "./project-documents.js";
import { addFileToProjectLibrary } from "./library-add.js";

export type AddContextFileResult =
  | { success: true; ref: string; name: string; sizeBytes: number; id: string }
  | { success: false; error: string };

/** Copy `sourcePath` (a file) into the project's files and mark it In context; the copy is undone when marking fails. */
export function addProjectContextFile(input: {
  projectRoot: string;
  sourcePath: string;
  filename?: string;
  /** What the document is called in the list (the file name when absent). */
  name?: string;
  userAdded?: boolean;
  fromProject?: boolean;
  /** Called with the file the add will create, before it exists (the write plane's pre-image). */
  beforeCreate?: (fileAbs: string) => void;
}): AddContextFileResult {
  if (readProjectDocuments(input.projectRoot).length >= MAX_PROJECT_DOCUMENTS) {
    return { success: false, error: `at most ${MAX_PROJECT_DOCUMENTS} documents` };
  }
  const added = addFileToProjectLibrary({
    projectRoot: input.projectRoot,
    sourcePath: input.sourcePath,
    ...(input.filename ? { filename: input.filename } : {}),
    ...(input.userAdded === false ? { userAdded: false } : {}),
    ...(input.fromProject === true ? { fromProject: true } : {}),
    ...(input.beforeCreate ? { beforeCreate: input.beforeCreate } : {})
  });
  if (!added.success) return added;
  if (!added.fileRef) {
    fs.rmSync(added.absolutePath, { recursive: true, force: true });
    return { success: false, error: "not a file" };
  }
  const marked = setFileInContext(input.projectRoot, added.fileRef, true, input.name);
  if (!marked.success) {
    fs.rmSync(added.absolutePath, { recursive: true, force: true });
    return marked;
  }
  const row = readProjectDocuments(input.projectRoot).find((entry) => entry.ref === added.fileRef);
  return {
    success: true,
    ref: added.fileRef,
    name: typeof row?.name === "string" ? row.name : added.name,
    sizeBytes: typeof row?.sizeBytes === "number" ? row.sizeBytes : 0,
    id: typeof row?.id === "string" ? row.id : ""
  };
}
