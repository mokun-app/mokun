/**
 * How a read ends as a DocumentArtifact: complete, partial with its limitation,
 * or unavailable with the reason.
 */

import path from "node:path";

import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { joinDocumentUnits } from "./disclosure.js";
import { DocumentSourceAdmissionError } from "./source-admission.js";
import type { DocumentArtifact, DocumentKind, DocumentSourceFacts, DocumentUnit } from "./types.js";

export function finalizeArtifact(
  filename: string,
  kind: DocumentKind,
  units: DocumentUnit[],
  visionCapable: boolean,
  source: DocumentSourceFacts,
  limitation?: { code: string; message: string }
): DocumentArtifact {
  const text = joinDocumentUnits(units);
  const partial = units.some((unit) => unit.partial) || Boolean(limitation);
  return {
    filename,
    kind,
    units,
    text,
    charCount: text.length,
    truncated: false,
    visionCapable,
    extractionOutcome: partial ? "partial" : "complete",
    source,
    ...(limitation ? { limitation } : {})
  };
}

type Limitation = { code: string; message: string };

/** Excluded package parts are named, never silently dropped. */
export function excludedPartsLimitation(source: DocumentSourceFacts): Limitation | undefined {
  const parts = source.excludedParts ?? [];
  if (parts.length === 0) return undefined;
  const shown = parts
    .slice(0, 3)
    .map((part) => path.basename(part))
    .join(", ");
  const more = parts.length > 3 ? ` and ${parts.length - 3} more` : "";
  return {
    code: "active_parts_excluded",
    message: `${parts.length} embedded object or macro part${parts.length === 1 ? " was" : "s were"} not opened (${shown}${more}); the document's own text was read.`
  };
}

export function mergeLimitations(
  a: Limitation | undefined,
  b: Limitation | undefined
): Limitation | undefined {
  if (!a || !b) return a ?? b;
  return { code: a.code, message: `${a.message} ${b.message}` };
}

export function unavailableArtifact(
  filename: string,
  source: DocumentSourceFacts,
  error: unknown
): DocumentArtifact {
  const message = unknownErrorMessage(error);
  const isProtected = error instanceof DocumentSourceAdmissionError && error.code === "protected";
  // Admission succeeded, so the bytes are real: an image-only (scanned) PDF
  // still rasterizes for vision even when no text could be read. Encrypted
  // Office content cannot be rendered either.
  const ext = path.extname(filename).slice(1).toLowerCase();
  const visionCapable =
    !isProtected && (ext === "pdf" || ext === "pptx" || ext === "ppt" || ext === "odp");
  return {
    filename,
    kind: "unknown",
    units: [],
    text: "",
    charCount: 0,
    truncated: false,
    visionCapable,
    extractionOutcome: "unavailable",
    source,
    error: message,
    limitation: {
      code: isProtected
        ? "document_protected"
        : source.detectedMediaType === "application/zip"
          ? "archive_requires_entry_selection"
          : "attachment_extraction_unavailable",
      message
    }
  };
}
