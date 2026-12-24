import type {
  ImportApp,
  LeftOutCounts,
  MemoryCandidate,
  ProfileProposal,
  StyleProposal
} from "../../import/import-bundle.js";
import type { ImportReadErrorCode } from "../../import/import-read.js";

/** `download_list`: the picked file only lists the links of the real export. */
export type ImportErrorCode = ImportReadErrorCode | "expired" | "unavailable" | "invalid";
export type ImportRefused = { success: false; code: ImportErrorCode; error: string };

export type ImportChatChoice = "sidebar" | "searchable" | "none";

/** What an undo left in place because the user has used it since the import. */
export interface ImportUndoKept {
  /** Imported chats with a turn of the user's after the import. */
  chats: Array<{ id: string; title?: string }>;
  /** Imported projects that hold such a chat, or a chat, memory or file of the user's. */
  projects: Array<{ id: string; name?: string }>;
}

export interface IpcImportMethods {
  // Importing memories, chats and projects from another assistant (`import/`).
  // Local-only: a path names a file on this Mac. A preview lives in runtime memory (the
  // newest few) until `commitImport` consumes it; nothing is stored before the commit.
  /**
   * Read a pasted list or picked exports (.zip / .json / folder; several zips merge) into a
   * reviewable preview. `sort` asks the chat's current model to categorize, flag past plans and
   * superseded lines and propose profile + style; without a model or on failure the memories
   * come back as read with `sorted: false`. Exactly one of `paste` / `paths`; `paste.app` only names a pasted list's source.
   */
  previewImport: {
    params: {
      paste?: { text: string; app?: ImportApp };
      paths?: string[];
      sort: boolean;
    };
    result:
      | {
          success: true;
          previewId: string;
          app: ImportApp;
          sorted: boolean;
          profile?: ProfileProposal;
          style?: StyleProposal;
          memories: MemoryCandidate[];
          projects: Array<{
            id: string;
            name: string;
            /** The export has no name for this project; `name` is the title of its latest chat. */
            nameFromChat?: true;
            hasInstructions: boolean;
            fileCount: number;
            conversationCount: number;
          }>;
          /** The export does not say which chat belongs to which project: all chats are loose. */
          projectChatsUnknown?: true;
          looseConversations: { count: number; earliest?: string; latest?: string };
          customInstructions?: string;
          /** Items of the export that could not be read. */
          skipped: number;
          /** What the export holds that does not come along; absent when nothing is left behind. */
          leftOut?: LeftOutCounts;
        }
      | ImportRefused;
  };
  /**
   * Store the reviewed selection. Only what the client sends is applied: profile / style fields
   * (normalized like Settings), the kept memories (`id` from the preview, `text` possibly edited),
   * the chosen projects, and chats as `sidebar` (a project named after the app), `searchable`
   * (the same, archived) or `none`. `rememberGeneralChats: true` turns on memory in the Mokun
   * Chat space; `learn` starts a background pass over the imported chats with that model.
   */
  commitImport: {
    params: {
      previewId: string;
      profile?: ProfileProposal;
      style?: StyleProposal;
      memories: Array<{ id: string; text: string }>;
      projectIds: string[];
      chats: ImportChatChoice;
      rememberGeneralChats?: boolean;
      learn?: { provider: string; model: string };
    };
    result:
      | {
          success: true;
          batchId: string;
          counts: { memories: number; projects: number; files: number; chats: number };
          /** Memories of the Mokun Chat space were stored but are not recalled until memory is on there. */
          generalMemoryInactive?: true;
          /** The learning pass started; progress is in `getImportStatus`. */
          learning?: true;
        }
      | ImportRefused;
  };
  /**
   * Remove what a batch created (memories, chats, projects), except the chats the user has
   * continued since and the projects holding something of theirs; `kept` names both and is
   * absent when nothing stayed.
   */
  undoImport: {
    params: { batchId: string };
    result: {
      success: boolean;
      removed: { memories: number; chats: number; projects: number };
      kept?: ImportUndoKept;
      error?: string;
    };
  };
  /** Past batches (newest last) and the learning pass in flight, if any. */
  getImportStatus: {
    params: undefined;
    result: {
      batches: Array<{
        batchId: string;
        app: ImportApp;
        createdAt: string;
        counts: { memories: number; projects: number; chats: number };
      }>;
      learning?: { batchId: string; done: number; total: number };
    };
  };
}
