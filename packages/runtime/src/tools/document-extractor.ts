/**
 * Flat-text projection of the document plane. There is ONE reader —
 * `tools/document/extract-artifact.ts` — and this module only projects its
 * addressed units to plain text (page / slide / sheet / section markers
 * included) for callers that want a string: context injection (bounded),
 * analysis (`file_text`, complete), web page fetches and project documents.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { countTokens, truncateToTokenLimit } from "../utils/tokenizer.js";
import { extractDocumentArtifact, looksLikeBinaryContent } from "./document/extract-artifact.js";
import { OCR_IMAGE_EXTENSIONS, TEXTUTIL_EXTENSIONS } from "./document/formats/legacy.js";
import {
  DIRECT_TEXT_DOCUMENT_EXTENSIONS,
  assertDocumentSourceAdmissible
} from "./document/source-admission.js";
import { decodeDelimitedBytes } from "../utils/run-analysis-delimited-text.js";
import type { DocumentArtifact, DocumentSourceFacts } from "./document/types.js";
import { EMAIL_EXTENSIONS } from "./document/formats/email.js";
import { IWORK_EXTENSIONS } from "./document/platform-services.js";
import { scaleToolBudget } from "../utils/tool-call-context.js";

export { looksLikeBinaryContent } from "./document/extract-artifact.js";
export { MAX_DOCUMENT_PAGES, MAX_OCR_PAGES } from "./document/formats/pdf.js";
export { MAX_SPREADSHEET_CELLS } from "./document/formats/xlsx.js";

// Context injection keeps a token-aware cap (default-window size, scaled to the live
// window); analysis gets everything.
const MAX_DOCUMENT_TOKENS = 25_000; // @provenance derived base at the default window; scaleToolBudget scales it to the live one

const EXTRACTION_EXTENSIONS = new Set([
  ...TEXTUTIL_EXTENSIONS,
  ...OCR_IMAGE_EXTENSIONS,
  "pdf",
  "pptx",
  "ppt",
  "odp",
  "xlsx",
  "xls",
  "ods",
  "epub",
  ...EMAIL_EXTENSIONS,
  ...IWORK_EXTENSIONS
]);

export interface ExtractedDocument {
  filename: string;
  text: string;
  charCount: number;
  truncated: boolean;
}

/** Whether this format needs a document decoder rather than a text read. */
export function requiresDocumentExtraction(filePath: string): boolean {
  return EXTRACTION_EXTENSIONS.has(path.extname(filePath).slice(1).toLowerCase());
}

/**
 * Plain text of an artifact. Single-body text files project to their raw
 * text (no heading); every structured format keeps its unit markers so the
 * reader can still tell page 4 from page 5.
 */
export function projectArtifactText(artifact: DocumentArtifact): string {
  const only = artifact.units.length === 1 ? artifact.units[0] : undefined;
  if (only && only.kind === "body" && !only.ref) return only.text;
  return artifact.text;
}

export async function extractDocumentText(
  filePath: string,
  options: { purpose?: "context" | "analysis"; admittedSource?: DocumentSourceFacts } = {}
): Promise<ExtractedDocument> {
  const filename = path.basename(filePath);
  let text: string;
  if (DIRECT_TEXT_DOCUMENT_EXTENSIONS.has(path.extname(filePath).slice(1).toLowerCase())) {
    // Plain-text files (incl. CSV/TSV callers parse themselves) stay verbatim.
    if (!options.admittedSource) await assertDocumentSourceAdmissible(filePath);
    text = decodeDelimitedBytes(await readFile(filePath)).text.trim();
  } else {
    const artifact = await extractDocumentArtifact(filePath);
    if (artifact.extractionOutcome === "unavailable" || artifact.extractionOutcome === "failed") {
      throw new Error(artifact.error ?? `Could not extract text from "${filename}".`);
    }
    text = projectArtifactText(artifact).trim();
  }
  if (looksLikeBinaryContent(text)) {
    throw new Error(`Cannot extract text from "${filename}" — binary or unsupported format.`);
  }
  if (options.purpose === "analysis") {
    return { filename, text, charCount: text.length, truncated: false };
  }
  const tokenCount = countTokens(text);
  const maxTokens = scaleToolBudget(MAX_DOCUMENT_TOKENS);
  const truncated = tokenCount > maxTokens;
  if (truncated) {
    const kbs = Math.ceil(text.length / 1024);
    text =
      truncateToTokenLimit(text, maxTokens) +
      `\n\n[… document truncated — original was ${kbs} KB / ${tokenCount} tokens, showing the first ${maxTokens} tokens. ` +
      `Read later parts with workspace_read and a ref (e.g. #p=40, #slide=12, Sheet!A500:F900) or offset.]`;
  }
  return { filename, text, charCount: text.length, truncated };
}
