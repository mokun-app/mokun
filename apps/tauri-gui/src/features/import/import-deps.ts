/**
 * What the import flow needs from the app, built once by the host
 * (`app/import-ports.ts`) from the runtime transport and the native picker
 * command: the flow owns no IO, and never sees or names a path.
 */

import type {
  ImportApp,
  ImportCommitOutcome,
  ImportCommitParams,
  ImportPreviewOutcome,
  ImportStatus,
  ImportUndoOutcome
} from "../../domain/import-preview.js";

export interface ImportModelContext {
  provider: string;
  providerName: string;
  model: string;
  /** The provider runs on this computer: chats never leave it. */
  local: boolean;
}

export interface ImportContext {
  /** The model chats run on now; null while none is configured. */
  model: ImportModelContext | null;
  /** `chatSpaceMemoryEnabled`: memory already on in general chats. */
  chatSpaceMemory: boolean;
}

export interface ImportDeps {
  /** Pasted text → `previewImport {paste, sort: true}` through the generic transport. */
  previewPaste: (text: string, app: ImportApp | undefined) => Promise<ImportPreviewOutcome>;
  /** The native picker; `add` keeps the files granted so far. Null without a desktop bridge. */
  pick: ((kind: "files" | "folder", add: boolean) => Promise<ImportPreviewOutcome>) | null;
  commit: (params: ImportCommitParams) => Promise<ImportCommitOutcome>;
  /** The model and memory facts the screens word their questions with; `chosen` is a model picked a moment ago. */
  context: (chosen?: { provider: string; model: string }) => Promise<ImportContext>;
  /** Opens an assistant's website in the system browser. */
  openUrl: (url: string) => void;
  /** Forgets the files granted for the flow that ended. */
  forget: () => void;
}

/** Past imports: Settings lists them and undoes one. */
export interface ImportManageDeps {
  status: () => Promise<ImportStatus>;
  undo: (batchId: string) => Promise<ImportUndoOutcome>;
}
