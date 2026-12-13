export interface IpcDeletedFileMethods {
  // Recently deleted project files (`chat/library-deleted.ts`): deleting a
  // library entry (`removeChatLibraryEntry`) moves it into
  // `<project>/.mokun/deleted/`, outside every listing, index and grant. These
  // calls are the host's alone (not companion): they give files back to, or
  // erase them from, the project. Project-addressed: `projectId`, else the
  // project this runtime serves.
  /**
   * The project's deleted entries, newest first. An entry stays until
   * `expiresAt` (the retention is the runtime's, never a client constant) and is
   * dropped when this list or a later delete finds it past that; `origin` is the
   * library origin it had (see `listChatFiles`), `keptBy` the chat that kept it.
   */
  listDeletedProjectFiles: {
    params: { projectId?: string } | undefined;
    result: {
      success: boolean;
      entries?: Array<{
        id: string;
        /** `library/<name>`: where it sat. */
        ref: string;
        name: string;
        /** ISO time of the delete. */
        deletedAt: string;
        /** ISO time after which it is dropped. */
        expiresAt: string;
        origin?: import("../../chat/library-origin.js").LibraryOrigin;
        keptBy?: string;
      }>;
      error?: string;
    };
  };
  /**
   * Put a deleted entry back at its old ref (`library/<name>-N` when the name is
   * taken: `renamed`). `redirected` says the chat that kept it follows it again;
   * false when that chat is gone. A rewind that already moved the entry back
   * leaves nothing to restore (`success: false`).
   */
  restoreDeletedProjectFile: {
    params: { projectId?: string; id: string };
    result: {
      success: boolean;
      path?: string;
      absolutePath?: string;
      renamed?: boolean;
      redirected?: boolean;
      error?: string;
    };
  };
  /** Erase one deleted entry for good (`success: false` for an unknown id). */
  purgeDeletedProjectFile: {
    params: { projectId?: string; id: string };
    result: { success: boolean; error?: string };
  };
}
