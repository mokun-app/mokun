/**
 * The server's answers (locations, hover text, workspace edits) as the client's
 * own shapes.
 */

import path from "node:path";

import { readDecodedText } from "../utils/text-file-codec.js";
import { fromFileUri } from "./synced-documents.js";
import type { LspLocation, LspRenameResult, LspTextEdit } from "../contracts/lsp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

function mapLocation(raw: unknown): LspLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as { uri?: string; range?: { start?: { line?: number; character?: number } } };
  if (!record.uri || !record.range?.start) return null;
  return {
    filePath: fromFileUri(record.uri),
    line: (record.range.start.line ?? 0) + 1,
    column: (record.range.start.character ?? 0) + 1
  };
}

export function mapLocations(raw: unknown): LspLocation[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map(mapLocation).filter((location): location is LspLocation => location !== null);
  }
  const single = mapLocation(raw);
  return single ? [single] : [];
}

function mapTextEdits(filePath: string, raw: unknown): LspTextEdit[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as {
      range?: {
        start?: { line?: number; character?: number };
        end?: { line?: number; character?: number };
      };
      newText?: string;
    };
    if (!record.range?.start || !record.range.end) return [];
    return [
      {
        filePath,
        startLine: (record.range.start.line ?? 0) + 1,
        startColumn: (record.range.start.character ?? 0) + 1,
        endLine: (record.range.end.line ?? 0) + 1,
        endColumn: (record.range.end.character ?? 0) + 1,
        newText: typeof record.newText === "string" ? record.newText : ""
      }
    ];
  });
}

/**
 * Hover `contents` is `MarkupContent`, a `MarkedString` (string or
 * `{language, value}`) or an array of them — flatten all three to text.
 */
export function hoverContentsToText(contents: unknown): string {
  if (typeof contents === "string") return contents.trim();
  if (Array.isArray(contents)) {
    return contents
      .map((part) => hoverContentsToText(part))
      .filter(Boolean)
      .join("\n\n");
  }
  if (contents && typeof contents === "object") {
    const record = contents as { value?: unknown; language?: unknown };
    if (typeof record.value !== "string") return "";
    const value = record.value.trim();
    return typeof record.language === "string" && value
      ? `\`\`\`${record.language}\n${value}\n\`\`\``
      : value;
  }
  return "";
}

/**
 * The text edits of a `WorkspaceEdit`. A `documentChanges` entry that creates,
 * renames or deletes a file cannot be applied here, and applying only its text
 * edits would leave the project half-changed — so its kind is reported and no
 * edit is.
 */
export function workspaceEditTexts(result: unknown): {
  edits: LspTextEdit[];
  fileOperation?: string;
} {
  const edit = result as
    { changes?: Record<string, unknown[]>; documentChanges?: unknown[] } | null | undefined;
  if (Array.isArray(edit?.documentChanges)) {
    const edits: LspTextEdit[] = [];
    for (const change of edit.documentChanges) {
      if (!change || typeof change !== "object") continue;
      const record = change as {
        kind?: string;
        textDocument?: { uri?: string };
        edits?: unknown[];
      };
      if (typeof record.kind === "string") return { edits: [], fileOperation: record.kind };
      if (record.textDocument?.uri) {
        edits.push(...mapTextEdits(fromFileUri(record.textDocument.uri), record.edits));
      }
    }
    if (edits.length > 0) return { edits };
  }
  return {
    edits: Object.entries(edit?.changes ?? {}).flatMap(([uri, list]) =>
      mapTextEdits(fromFileUri(uri), list)
    )
  };
}

export function workspaceEditToRenameResult(result: unknown): LspRenameResult {
  const { edits, fileOperation } = workspaceEditTexts(result);
  if (fileOperation) {
    return {
      status: "refused",
      message: `The language server's rename also needs a file operation (${fileOperation}), which is not supported. Nothing was changed.`
    };
  }
  return edits.length > 0
    ? { status: "edits", edits }
    : {
        status: "refused",
        message:
          "The language server returned no edits for this rename: it cannot rename the symbol."
      };
}

/** A rename answer with, per edited file (resolved path), the text its positions refer to. */
export type AnsweredRename =
  Extract<LspRenameResult, { status: "refused" }> | ({ status: "edits" } & AnsweredEdits);

export interface AnsweredEdits {
  edits: LspTextEdit[];
  answeredTexts: ReadonlyMap<string, string>;
}

/**
 * A file the server never held is one it read from disk itself; what it read is
 * taken to be the file's text as the answer arrives.
 */
export async function withAnsweredTexts(
  edits: LspTextEdit[],
  heldTexts: Map<string, string>
): Promise<AnsweredEdits> {
  for (const filePath of new Set(edits.map((edit) => path.resolve(edit.filePath)))) {
    if (heldTexts.has(filePath)) continue;
    try {
      heldTexts.set(filePath, await readDecodedText(filePath));
    } catch (error) {
      // Without a text the file cannot pass the check before writing.
      noteSuppressedError("protocol-results.withAnsweredTexts", error, "probe");
    }
  }
  return { edits, answeredTexts: heldTexts };
}
