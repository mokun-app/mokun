import { addFileToProjectLibrary, type LibraryAddResult } from "./library-add.js";

import { findChatProject } from "./chat-project-index.js";

/**
 * Add a file or folder the user chose to a chat project's library
 * (`addFileToProjectLibrary`). The client supplies a path from the native
 * picker or a drop (the same trust model as `attachChatProjectDocument`); the
 * source is only read.
 */
export function addChatProjectLibraryFile(
  configDir: string,
  id: string,
  sourcePath: string,
  filename?: string
): LibraryAddResult {
  const record = findChatProject(configDir, id);
  if (!record) return { success: false, error: "project not found" };
  return addFileToProjectLibrary({
    projectRoot: record.rootPath,
    sourcePath,
    ...(filename ? { filename } : {})
  });
}
