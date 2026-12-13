export interface IpcContextFileMethods {
  // Project documents are a state of the project's files (`chat/project-documents.ts`):
  // a library file (`library/<entry>/<file>`, as `listChatFiles` / `listProjectArtifacts`
  // name it) is "In context" when the project's manifest lists it — every chat's
  // project summary lists it, it is indexed for project knowledge search and it is
  // read-only for the agent. Listings carry `inContext: true` on such a file. The older
  // copies under `documents/` stay as they were and are listed by
  // `listProjectArtifacts` as `area: "document"` entries (`inContext: true`,
  // origin the user); `removeChatProjectDocument` still removes them, and takes a
  // file out of context (never deleting it) when given its ref as `storedPath`.
  /**
   * Mark a project file In context, or take it out again. Nothing is copied or
   * deleted; the call is idempotent. Refused (`success: false`) for a ref that
   * is not a file of the project's library, a file over 25 MB, or a 51st document.
   * Deleting the file's entry (`removeChatLibraryEntry`) drops the mark.
   */
  setChatProjectFileInContext: {
    params: { id: string; ref: string; inContext: boolean };
    result: { success: boolean; inContext?: boolean; error?: string };
  };
}
