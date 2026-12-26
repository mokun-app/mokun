/** What an undo left in place because the user has used it since the import. */
export interface ImportUndoKept {
  /** Imported chats with a turn of the user's after the import. */
  chats: Array<{ id: string; title?: string }>;
  /** Imported projects that hold such a chat, or a chat, memory or file of the user's. */
  projects: Array<{ id: string; name?: string }>;
}

/** What `undoImport` answers: what it removed and what it left in place. */
export interface UndoResult {
  success: boolean;
  removed: { memories: number; chats: number; projects: number };
  kept?: ImportUndoKept;
  error?: string;
}
