/**
 * Ports the workspace editor needs from its owner: text / base64 reads and
 * checkpointed writes (`app/workspace-file-io.ts` implements them over the
 * runtime IPC), plus the open-request shape the explorer / Quick Open send.
 */

export interface ReadRefusal {
  ok: false;
  error: string;
  reason?: string;
  sizeBytes?: number;
  modifiedAtMs?: number;
}

export type ReadFileOutcome =
  { ok: true; content: string; modifiedAtMs: number; sizeBytes?: number } | ReadRefusal;

export type ReadBinaryOutcome =
  | { ok: true; contentBase64: string; mimeType: string; modifiedAtMs: number; sizeBytes: number }
  | ReadRefusal;

export type WriteFileOutcome =
  { ok: true; modifiedAtMs?: number } | { ok: false; conflict?: boolean; error?: string };

export interface EditorFileIO {
  readFile: (path: string, options?: { maxBytes?: number }) => Promise<ReadFileOutcome>;
  /** Image previews; without it images show the binary placeholder. */
  readFileBase64?: (path: string, options?: { maxBytes?: number }) => Promise<ReadBinaryOutcome>;
  writeFile: (
    path: string,
    content: string,
    expectedModifiedAtMs: number,
    force?: boolean
  ) => Promise<WriteFileOutcome>;
}

export interface EditorOpenRequest {
  path: string;
  /** False = preview tab (single click / Space). */
  pinned: boolean;
  /** Distinguishes repeated requests for the same path. */
  nonce: number;
  /** Move keyboard focus into the editor once the file shows (Quick Open). */
  focus?: boolean;
  /** Select and scroll to these lines once the file shows (answer file links). */
  reveal?: EditorLineReveal;
}

/** 1-based line (or inclusive range) to reveal in a text document. */
export interface EditorLineReveal {
  line: number;
  endLine?: number;
}
