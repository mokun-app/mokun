/**
 * Attachment evidence plane — when the user attaches a file it is copied to
 * uploads/, but small local models still invent analyses from chat memory
 * without reading it. One mechanism (the chat tool surface is fixed, so every
 * reader is always offered):
 *   1. inject a short ephemeral directive with exact path= values
 *   2. treat unread attachment paths as incomplete evidence (final-turn gate)
 *      unless DOC_CONTEXT / vision attach already covered them
 *
 * Vision/DOC_CONTEXT remain the fast path when they arrive; this plane is the
 * fallback that makes "file is in uploads/ but I didn't look" impossible.
 */

import {
  isTabularAttachmentDocument,
  resolveDocumentAttachmentDisclosure,
  workspaceRelativeAttachmentPath
} from "./document-attachment-context.js";
import type { DocumentKind, DocumentUnit } from "../tools/document/types.js";
import { hashEvidenceSubjects } from "./evidence/evidence-ledger.js";
import { normalizeAttachmentEvidencePath } from "./attachment-evidence-ledger.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
export {
  ATTACHMENT_DERIVED_RESULT_CHECK_ID,
  ATTACHMENT_MATERIALIZED_OUTPUT_CHECK_ID,
  ATTACHMENT_SOURCE_AVAILABILITY_CHECK_ID,
  ATTACHMENT_SOURCE_CONSUMED_CHECK_ID,
  attachmentAnalysisCheckArgsHash,
  attachmentSourceConsumedArgsHash,
  hasAttachmentAnalysisPass,
  hasFreshAttachmentSourceAvailability,
  hasFreshAttachmentSourceConsumption,
  normalizeAttachmentEvidencePath,
  recordAttachmentSourceAvailability
} from "./attachment-evidence-ledger.js";

export const ATTACHMENT_EVIDENCE_SENTINEL = "[ATTACHMENT_EVIDENCE]";
/** Limitation of an image whose turn takes no image input at all: no read can attach its pixels. */
export const TEXT_ONLY_VISION_LIMITATION = {
  code: "vision_model_text_only",
  message: "The model serving this chat takes no image input."
} as const;

export interface AttachmentEvidenceTarget {
  /** Workspace-relative path (uploads/…). */
  path: string;
  /** Stable storage/transport identity when the attachment source provides one. */
  id?: string;
  /** Citation label for this turn (`A1`, …) — the model cites `[A1]` / `[A1 p. 3]`. */
  sourceLabel?: string;
  filename: string;
  kind: "image" | "document";
  /** Parser-derived kind; never infer a creator from this field alone. */
  documentKind?: DocumentKind;
  /** Hash of the admitted managed bytes when the source exists. */
  sourceHash?: string;
  /** Submit/task epoch that froze this projection. */
  sourceEpoch?: string;
  /** Parser/extractor outcome; filename extensions are never enough to claim success. */
  extractionOutcome?: "complete" | "partial" | "failed" | "unavailable";
  /** Representation actually available to the analysis/consumer plane. */
  analysisRepresentation?: "table" | "data" | "text" | "unavailable";
  /** Declared extraction scope, when the document plane exposed structured units. */
  unitCount?: number;
  /** Units made available to the provider in this projection, when known. */
  disclosedUnitCount?: number;
  /** Total extracted units, when known. */
  totalUnitCount?: number;
  /** Decoded characters available before provider disclosure budgeting. */
  decodedCharacters?: number;
  /** True when the model-facing disclosure omitted source content. */
  truncated?: boolean;
  /** Whether provider pixels are available for this source. */
  visionState?: "available" | "unavailable" | "not_applicable";
  /** The managed path is available to the canonical consumer. */
  pathAvailable?: boolean;
  /** Structured extraction/loader failure, if any. */
  error?: string;
  /** Structured, bounded reason a requested consumer cannot use this source. */
  limitation?: { code: string; message: string };
  /** Content-derived media type, used only as local format evidence. */
  detectedMediaType?: string;
  /** The existing analysis loader should be used directly for this attachment. */
  analysisReady?: boolean;
}

export type AttachmentEvidenceOperation =
  | "observe"
  | "inspect"
  | "compute"
  | "transform"
  | "materialize"
  | "manage";

export interface AttachmentAnalysisEvidenceCandidate {
  path: string;
  operation: Extract<AttachmentEvidenceOperation, "inspect" | "compute">;
  outcome: "pass" | "fail" | "partial";
  /** A compact result scope, never raw source content. */
  scope?: string;
  outputFile?: string;
}

/**
 * Shortest printed line that still proves analysis output. Filters empty
 * separators and stray whitespace, accepts any real report line.
 */
const ANALYSIS_LOG_MIN_LINE_LENGTH = 8;

/**
 * Record only a successful, structured run_analysis envelope. Tool arguments
 * alone are insufficient evidence: a missing-file call can mention the right
 * attachment while producing no analysis at all.
 */
export function extractAttachmentAnalysisEvidence(
  toolName: string,
  content: string
): AttachmentAnalysisEvidenceCandidate[] {
  if (toolName !== "run_analysis") return [];
  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(content);
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    parsed = value as Record<string, unknown>;
  } catch (error) {
    noteSuppressedError(
      "attachment-evidence-policy.extractAttachmentAnalysisEvidence",
      error,
      "probe"
    );

    return [];
  }
  const hasSubstantiveLogs = (value: Record<string, unknown>): boolean => {
    const logs = value.logs;
    if (!Array.isArray(logs)) return false;
    // Report-shaped compute often ends in print(...) — the harness's
    // notebook-style last-expression eval turns that into a fabricated
    // null result while the real answer sits in the logs channel. Count
    // printed output as the produced evidence; an empty run stays empty.
    return logs.some(
      (line) => typeof line === "string" && line.trim().length >= ANALYSIS_LOG_MIN_LINE_LENGTH
    );
  };
  const resultHasMeaningfulPayload = (value: Record<string, unknown>): boolean => {
    if (value.success !== true) return false;
    if (value.analysisSourceUsed === false) return false;
    const resultValue = value.result;
    const hasResultProperty = Object.prototype.hasOwnProperty.call(value, "result");
    const hasResultValue =
      hasResultProperty &&
      resultValue !== null &&
      !(typeof resultValue === "string" && resultValue.trim().length === 0);
    if (hasResultProperty) return hasResultValue || hasSubstantiveLogs(value);
    return typeof value.rowCount === "number" || Array.isArray(value.columns);
  };
  const validateOutputMetadata = (value: Record<string, unknown>): boolean => {
    if (!Object.prototype.hasOwnProperty.call(value, "outputFile")) return true;
    return (
      typeof value.outputFile === "string" &&
      value.outputFile.trim().length > 0 &&
      typeof value.bytesWritten === "number" &&
      Number.isFinite(value.bytesWritten) &&
      value.bytesWritten > 0
    );
  };
  const candidates: Array<{ value: Record<string, unknown>; path: string }> = [];
  const addCandidate = (value: Record<string, unknown>, rawPath: unknown): void => {
    if (typeof rawPath !== "string") return;
    const path = normalizeAttachmentEvidencePath(rawPath);
    if (!path) return;
    candidates.push({ value, path });
  };

  if (Array.isArray(parsed.files)) {
    for (const entry of parsed.files) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const value = entry as Record<string, unknown>;
      addCandidate(value, value.analyzedFile);
    }
  } else {
    addCandidate(parsed, parsed.analyzedFile);
    if (Array.isArray(parsed.analyzedFiles)) {
      for (const rawPath of parsed.analyzedFiles) addCandidate(parsed, rawPath);
    }
  }

  const seen = new Set<string>();
  const evidence: AttachmentAnalysisEvidenceCandidate[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.path)) continue;
    seen.add(candidate.path);
    const pass =
      resultHasMeaningfulPayload(candidate.value) && validateOutputMetadata(candidate.value);
    evidence.push({
      path: candidate.path,
      operation:
        typeof candidate.value.analysisOperation === "string" &&
        candidate.value.analysisOperation === "compute"
          ? "compute"
          : "inspect",
      outcome: pass ? "pass" : candidate.value.success === true ? "partial" : "fail",
      ...(typeof candidate.value.analysisScope === "string"
        ? { scope: candidate.value.analysisScope }
        : {}),
      ...(typeof candidate.value.outputFile === "string"
        ? { outputFile: normalizeAttachmentEvidencePath(candidate.value.outputFile) }
        : {})
    });
  }
  return evidence;
}

function analysisRepresentationForDocument(doc: {
  filename: string;
  kind?: DocumentKind;
  text?: string;
}): NonNullable<AttachmentEvidenceTarget["analysisRepresentation"]> {
  if (isTabularAttachmentDocument(doc)) return "table";
  if (/\.(?:json|json5)$/i.test(doc.filename)) return "data";
  if (doc.kind === "unknown" && !doc.text?.trim()) return "unavailable";
  return "text";
}

type EvidenceDocument = {
  id?: string;
  sourceLabel?: string;
  filename: string;
  originalPath?: string;
  text?: string;
  kind?: DocumentKind;
  units?: DocumentUnit[];
  truncated?: boolean;
  visionCapable?: boolean;
  sourceHash?: string;
  detectedMediaType?: string;
  extractionOutcome?: "complete" | "partial" | "failed" | "unavailable";
  error?: string;
  limitation?: { code: string; message: string };
};

type EvidenceImage = {
  id?: string;
  originalPath: string;
  visionCapable?: boolean;
  limitation?: { code: string; message: string };
};

interface EvidenceTargetContext {
  sourceEpoch?: string;
  maxPromptTokens?: number;
  budgets?: ReadonlyMap<string, number>;
}

function documentEvidenceTarget(
  doc: EvidenceDocument,
  rel: string,
  options: EvidenceTargetContext
): AttachmentEvidenceTarget {
  const analysisReady = isTabularAttachmentDocument(doc);
  const totalUnitCount = Array.isArray(doc.units) ? doc.units.length : undefined;
  const disclosure = resolveDocumentAttachmentDisclosure(
    {
      id: doc.id ?? doc.filename,
      filename: doc.filename,
      text: doc.text ?? "",
      ...(doc.originalPath ? { originalPath: doc.originalPath } : {}),
      ...(doc.kind ? { kind: doc.kind } : {}),
      ...(doc.units ? { units: doc.units } : {}),
      ...(doc.truncated !== undefined ? { truncated: doc.truncated } : {}),
      ...(doc.visionCapable !== undefined ? { visionCapable: doc.visionCapable } : {})
    },
    options.maxPromptTokens,
    doc.id ? options.budgets?.get(doc.id) : undefined
  );
  const extractionOutcome =
    doc.extractionOutcome ??
    (doc.kind === "unknown" && !doc.text?.trim()
      ? "unavailable"
      : doc.truncated === true
        ? "partial"
        : "complete");
  return {
    path: rel,
    ...(doc.id ? { id: doc.id } : {}),
    ...(doc.sourceLabel ? { sourceLabel: doc.sourceLabel } : {}),
    filename: doc.filename,
    kind: "document",
    ...(doc.kind ? { documentKind: doc.kind } : {}),
    ...(doc.detectedMediaType ? { detectedMediaType: doc.detectedMediaType } : {}),
    ...(doc.sourceHash ? { sourceHash: doc.sourceHash } : {}),
    extractionOutcome,
    analysisRepresentation: analysisRepresentationForDocument(doc),
    ...(totalUnitCount !== undefined
      ? {
          unitCount: totalUnitCount,
          totalUnitCount,
          ...(disclosure.disclosedUnitCount !== undefined
            ? { disclosedUnitCount: disclosure.disclosedUnitCount }
            : {})
        }
      : {}),
    ...(typeof doc.text === "string" ? { decodedCharacters: doc.text.length } : {}),
    truncated: doc.truncated === true || disclosure.disclosed,
    ...(doc.visionCapable !== undefined
      ? { visionState: doc.visionCapable ? "available" : "unavailable" }
      : {}),
    pathAvailable: true,
    ...(doc.error ? { error: doc.error } : {}),
    ...(options.sourceEpoch ? { sourceEpoch: options.sourceEpoch } : {}),
    ...(doc.limitation
      ? { limitation: doc.limitation }
      : extractionOutcome === "unavailable"
        ? {
            limitation: {
              code: "attachment_extraction_unavailable",
              message: "No decoded document representation is available."
            }
          }
        : {}),
    ...(analysisReady ? { analysisReady: true } : {})
  };
}

function imageEvidenceTarget(
  img: EvidenceImage,
  rel: string,
  options: EvidenceTargetContext
): AttachmentEvidenceTarget {
  const filename = img.originalPath.split(/[\\/]/).pop() ?? rel;
  return {
    path: rel,
    ...(img.id ? { id: img.id } : {}),
    filename,
    kind: "image",
    // ImageAttachment instances are already provider-bound pixel payloads.
    // Explicit false is retained for a caller that knows the provider cannot
    // consume them; absence is not "not applicable" for an actual image.
    ...(img.visionCapable === false
      ? { visionState: "unavailable" as const }
      : img.visionCapable === true
        ? { visionState: "available" as const }
        : { visionState: "unavailable" as const }),
    pathAvailable: true,
    extractionOutcome: "complete",
    analysisRepresentation: "unavailable",
    ...(img.visionCapable === true
      ? {}
      : {
          limitation: img.limitation ?? {
            code: "vision_delivery_unavailable",
            message: "Provider pixel delivery is not available for this image projection."
          }
        }),
    ...(options.sourceEpoch ? { sourceEpoch: options.sourceEpoch } : {})
  };
}

/** A target without a hash in its report gets the hash of the file as it is on disk now. */
async function fillMissingSourceHashes(
  workspaceRoot: string,
  out: AttachmentEvidenceTarget[]
): Promise<void> {
  const missingHashTargets = out.filter((target) => !target.sourceHash);
  const subjectHashes = await hashEvidenceSubjects(
    workspaceRoot,
    missingHashTargets.map((target) => target.path)
  );
  for (const target of missingHashTargets) {
    const sourceHash = subjectHashes[target.path];
    if (sourceHash && sourceHash !== "missing" && sourceHash !== "outside-workspace") {
      target.sourceHash = sourceHash;
    }
  }
}

export async function collectAttachmentEvidenceTargets(
  options: EvidenceTargetContext & {
    workspaceRoot: string;
    /** Inline allocations shared with DOC_CONTEXT so scope facts match what was sent. */
    budgets?: ReadonlyMap<string, number>;
    documents: EvidenceDocument[];
    images: EvidenceImage[];
  }
): Promise<AttachmentEvidenceTarget[]> {
  const out: AttachmentEvidenceTarget[] = [];
  const seen = new Set<string>();
  for (const doc of options.documents) {
    const rel = workspaceRelativeAttachmentPath(doc.originalPath, options.workspaceRoot);
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    out.push(documentEvidenceTarget(doc, rel, options));
  }
  for (const img of options.images) {
    const rel = workspaceRelativeAttachmentPath(img.originalPath, options.workspaceRoot);
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    out.push(imageEvidenceTarget(img, rel, options));
  }
  await fillMissingSourceHashes(options.workspaceRoot, out);
  return out;
}

/**
 * Parse the exact attachment rows from the submit-context control. The
 * composer may collapse several system messages into one [TURN CONTROL
 * CONTEXT] block, so callers must parse the full control content rather than
 * assuming the evidence marker starts at byte zero.
 */
export function parseAttachmentEvidenceTargetsFromControls(
  controls: Iterable<{ message: { content?: unknown } }>
): AttachmentEvidenceTarget[] {
  const targets: AttachmentEvidenceTarget[] = [];
  const seen = new Set<string>();
  for (const control of controls) {
    const content = typeof control.message.content === "string" ? control.message.content : "";
    if (!content.includes(ATTACHMENT_EVIDENCE_SENTINEL)) continue;
    for (const match of content.matchAll(
      /\((\w+)\)\s+`([^`]+)`\s+→\s+path=`([^`]+)`(?:\s+\[tabular\])?/g
    )) {
      const kind = match[1] === "image" ? "image" : "document";
      const filename = match[2] ?? "";
      const path = normalizeAttachmentEvidencePath(match[3] ?? "");
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const tabularMarker = match[0]?.includes("[tabular]") === true;
      targets.push({
        path,
        filename,
        kind,
        ...(kind === "document" && (tabularMarker || isTabularAttachmentDocument({ filename }))
          ? { analysisReady: true }
          : {})
      });
    }
  }
  return targets;
}
