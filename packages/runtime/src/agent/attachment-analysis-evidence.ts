// ── Attachment analysis evidence ────────────────────────────────────────────
// What a successful analysis run proves about an attachment.
import type { AttachmentEvidenceOperation } from "./attachment-evidence-policy.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { normalizeAttachmentEvidencePath } from "./attachment-evidence-ledger.js";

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

function hasSubstantiveLogs(value: Record<string, unknown>): boolean {
  const logs = value.logs;
  if (!Array.isArray(logs)) return false;
  // Report-shaped compute often ends in print(...) — the harness's
  // notebook-style last-expression eval turns that into a fabricated
  // null result while the real answer sits in the logs channel. Count
  // printed output as the produced evidence; an empty run stays empty.
  return logs.some(
    (line) => typeof line === "string" && line.trim().length >= ANALYSIS_LOG_MIN_LINE_LENGTH
  );
}
function resultHasMeaningfulPayload(value: Record<string, unknown>): boolean {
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
}
function validateOutputMetadata(value: Record<string, unknown>): boolean {
  if (!Object.prototype.hasOwnProperty.call(value, "outputFile")) return true;
  return (
    typeof value.outputFile === "string" &&
    value.outputFile.trim().length > 0 &&
    typeof value.bytesWritten === "number" &&
    Number.isFinite(value.bytesWritten) &&
    value.bytesWritten > 0
  );
}

/** Each analyzed file the envelope names, with the fields that speak for it. */
function analyzedPathCandidates(
  parsed: Record<string, unknown>
): Array<{ value: Record<string, unknown>; path: string }> {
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
  return candidates;
}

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
      "attachment-analysis-evidence.extractAttachmentAnalysisEvidence",
      error,
      "probe"
    );

    return [];
  }
  const candidates = analyzedPathCandidates(parsed);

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
