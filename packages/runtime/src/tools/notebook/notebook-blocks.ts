/**
 * A notebook as the person reads it, top to bottom: text and code cells as Markdown, what the code
 * printed, its errors and its pictures. The clients draw the blocks and never parse the file.
 */

import { stripVTControlCharacters } from "node:util";

import { fenced } from "../../utils/markdown-fence.js";
import { truncate } from "../../utils/text-utils.js";
import { asScalarString, isRecord } from "../../utils/unknown-record.js";
import { cellSourceText, joinText, type Notebook, type NotebookCell } from "./notebook-document.js";

export type NotebookBlock =
  | { kind: "markdown" | "output" | "error"; text: string }
  | { kind: "image"; mimeType: string; base64: string };

/** Graphemes of one output; a printed table or log past it is cut. @provenance cap */
const MAX_OUTPUT_TEXT = 20_000;
/** Base64 characters of all pictures together: one answer over the local socket. @provenance cap */
const MAX_IMAGE_CHARS = 16_000_000;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

function printed(kind: "output" | "error", text: string): NotebookBlock[] {
  const plain = stripVTControlCharacters(text).trimEnd();
  return plain ? [{ kind, text: truncate(plain, MAX_OUTPUT_TEXT, "…") }] : [];
}

function outputBlocks(output: unknown): NotebookBlock[] {
  if (!isRecord(output)) return [];
  if (output.output_type === "stream") return printed("output", joinText(output.text));
  if (output.output_type === "error") {
    const trace = Array.isArray(output.traceback) ? output.traceback.join("\n") : "";
    return printed(
      "error",
      trace || `${asScalarString(output.ename)}: ${asScalarString(output.evalue)}`
    );
  }
  const data = isRecord(output.data) ? output.data : {};
  const mimeType = IMAGE_TYPES.find((type) => joinText(data[type]) !== "");
  if (mimeType) {
    return [{ kind: "image", mimeType, base64: joinText(data[mimeType]).replace(/\s+/gu, "") }];
  }
  const markdown = joinText(data["text/markdown"]);
  return markdown
    ? [{ kind: "markdown", text: truncate(markdown, MAX_OUTPUT_TEXT, "…") }]
    : printed("output", joinText(data["text/plain"]));
}

function codeLanguage(notebook: Notebook): string {
  const info = notebook.metadata.language_info;
  const name = isRecord(info) ? asScalarString(info.name) : "";
  return /^[\w+#-]+$/u.test(name) ? name : "python";
}

function cellBlocks(cell: NotebookCell, language: string): NotebookBlock[] {
  const source = cellSourceText(cell);
  if (cell.cell_type === "markdown")
    return source.trim() ? [{ kind: "markdown", text: source }] : [];
  const code: NotebookBlock[] = source.trim()
    ? [{ kind: "markdown", text: fenced(source, cell.cell_type === "code" ? language : "") }]
    : [];
  return [...code, ...(cell.outputs ?? []).flatMap(outputBlocks)];
}

/** Pictures past the budget are left out and counted. */
export function notebookBlocks(notebook: Notebook): { blocks: NotebookBlock[]; leftOut: number } {
  const language = codeLanguage(notebook);
  let room = MAX_IMAGE_CHARS;
  let leftOut = 0;
  const blocks = notebook.cells
    .flatMap((cell) => cellBlocks(cell, language))
    .filter((block) => {
      if (block.kind !== "image") return true;
      if (block.base64.length > room) {
        leftOut += 1;
        return false;
      }
      room -= block.base64.length;
      return true;
    });
  return { blocks, leftOut };
}
