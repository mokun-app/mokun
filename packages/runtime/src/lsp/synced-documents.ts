/**
 * The documents a language server holds open. For those the server answers from
 * the text it was sent, not from disk, so positions in an answer are only valid
 * for that text.
 */

import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

import { sourceLanguageForExtension } from "../symbols/source-languages.js";
import { readDecodedText } from "../tools/workspace-write/text-file-codec.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Documents kept synced on the server (and their text held here) at once; the
 * least recently synced one is closed when another arrives.
 * @provenance cap
 */
export const MAX_SYNCED_DOCUMENTS = 64;

export function toFileUri(absPath: string): string {
  return pathToFileURL(absPath).href;
}

export function fromFileUri(uri: string): string {
  if (uri.startsWith("file://")) return fileURLToPath(uri);
  return uri;
}

/** The LSP `languageId` for a file extension; tsserver derives JSX parsing from it. */
export function languageIdForExtension(ext: string): string {
  return sourceLanguageForExtension(ext)?.languageId ?? (ext.slice(1) || "plaintext");
}

export interface DocumentSync {
  uri: string;
  version: number;
  /** False when the server already had exactly this text (nothing was sent). */
  changed: boolean;
}

export class SyncedDocuments {
  private versions = new Map<string, number>();
  /** Map order is least → most recently synced. */
  private texts = new Map<string, string>();
  /** Ledger sequence at the latest sync of each document. */
  private seqs = new Map<string, number>();

  constructor(
    private readonly notify: (method: string, params: unknown) => void,
    private readonly ledgerSeq: () => number
  ) {}

  /**
   * Bring the server's copy of `absPath` to `text`: `didOpen` the first time,
   * `didChange` (full text) when it changed, then `didSave` — servers such as
   * rust-analyzer only run their compile check on save. Re-sending `didOpen`
   * for an open document is ignored by servers, which would freeze every
   * later diagnostic, hover and reference answer at the first text they saw.
   */
  sync(absPath: string, text: string): DocumentSync {
    const uri = toFileUri(absPath);
    const previous = this.texts.get(uri);
    this.texts.delete(uri);
    if (previous === text) {
      this.texts.set(uri, previous);
      return { uri, version: this.versions.get(uri) ?? 1, changed: false };
    }
    const version = this.send(uri, text, previous === undefined);
    this.closeLeastRecent(uri);
    return { uri, version, changed: true };
  }

  /**
   * Bring every open document up to the file on disk, and close those whose
   * file is gone or unreadable so the server stops answering for them.
   */
  async refreshFromDisk(): Promise<void> {
    await Promise.all(
      [...this.texts].map(async ([uri, held]) => {
        let text: string | null = null;
        try {
          text = await readDecodedText(fromFileUri(uri));
        } catch (error) {
          noteSuppressedError("synced-documents.refreshFromDisk", error, "probe");
        }
        // A sync that happened during the read is newer than what was read.
        if (this.texts.get(uri) !== held || text === held) return;
        if (text === null) this.close(uri);
        else this.send(uri, text, false);
      })
    );
  }

  /** The text the server holds for each open document, by resolved path. */
  snapshot(): Map<string, string> {
    return new Map([...this.texts].map(([uri, text]) => [path.resolve(fromFileUri(uri)), text]));
  }

  holds(uri: string, text: string): boolean {
    return this.texts.get(uri) === text;
  }

  seqOf(uri: string): number {
    return this.seqs.get(uri) ?? 0;
  }

  /** Forget everything without telling the server: its process is gone or new. */
  reset(): void {
    this.versions.clear();
    this.texts.clear();
    this.seqs.clear();
  }

  private send(uri: string, text: string, isNew: boolean): number {
    const version = (this.versions.get(uri) ?? 0) + 1;
    this.versions.set(uri, version);
    this.texts.set(uri, text);
    this.seqs.set(uri, this.ledgerSeq());
    if (isNew) {
      const languageId = languageIdForExtension(path.extname(fromFileUri(uri)).toLowerCase());
      this.notify("textDocument/didOpen", {
        textDocument: { uri, languageId, version, text }
      });
    } else {
      this.notify("textDocument/didChange", {
        textDocument: { uri, version },
        contentChanges: [{ text }]
      });
    }
    this.notify("textDocument/didSave", { textDocument: { uri } });
    return version;
  }

  /**
   * The version counter of a closed document stays, so a later `didOpen` of the
   * same file still carries a higher version than the server saw.
   */
  private close(uri: string): void {
    this.notify("textDocument/didClose", { textDocument: { uri } });
    this.texts.delete(uri);
    this.seqs.delete(uri);
  }

  private closeLeastRecent(keepUri: string): void {
    for (const uri of this.texts.keys()) {
      if (this.texts.size <= MAX_SYNCED_DOCUMENTS) return;
      if (uri !== keepUri) this.close(uri);
    }
  }
}
