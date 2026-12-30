import { measureToolFidelity } from "./fidelity-registry.js";
import type { OutcomeNote, ToolOutcome, ToolOutcomePresentation } from "./types.js";
import { formatFindingsPreview, type RankableFinding } from "../../tools/finding-priority.js";
import { takeJsonValue } from "../dialect/react-text-tool-markup.js";
import { looksLikePolicyBlockContent } from "../../tools/tool-result/tool-result-outcome.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecordOrEmpty, asScalarString } from "../../utils/unknown-record.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";

/** Cap for airlock error envelopes — must still fit local-model context. @provenance cap */
const ERROR_MESSAGE_CHAR_LIMIT = 2_000;

const REPLACED_FILE_NOTE = "host_upgrade";

/**
 * Adapt legacy tool JSON into a ToolOutcome.
 *
 * When a tool fails with structured findings (quality scan, verify, etc.),
 * do not dump a head-truncated raw JSON blob — that buries error-severity
 * blockers under warnings. Compress to summary + blocker-first findings.
 */
export function adaptLegacyToolOutcome(
  toolName: string,
  args: Record<string, unknown>,
  rawContent: string,
  normalizations: string[]
): ToolOutcome {
  const parsed = parseObject(rawContent);
  if (looksLikeLegacyError(rawContent) || parsed?.ok === false || parsed?.success === false) {
    return {
      status: "error",
      error: {
        code: typeof parsed?.error_code === "string" ? parsed.error_code : "tool_execution_failed",
        message: summarizeStructuredFailure(parsed, rawContent).slice(0, ERROR_MESSAGE_CHAR_LIMIT)
      }
    };
  }
  const fidelity = measureToolFidelity(toolName, args, parsed, normalizations);
  const notes = outputNotes(parsed);
  const noted = notes.length > 0 ? { notes } : {};
  if (fidelity) return { status: "ok_partial", value: parsed ?? rawContent, fidelity, ...noted };
  return { status: "ok", value: parsed ?? rawContent, ...noted };
}

/** Whether a create call replaced a file that was already there. */
export function replacedExistingFile(outcome: ToolOutcomePresentation | undefined): boolean {
  return outcome?.notes?.some((note) => note.code === REPLACED_FILE_NOTE) === true;
}

/** Typed fields a tool declares in its result for how the host handled the call. */
function outputNotes(parsed: Record<string, unknown> | null): OutcomeNote[] {
  const notes: OutcomeNote[] = [];
  if (parsed?.host_upgrade === "create_overwrite") {
    notes.push({ code: REPLACED_FILE_NOTE, fields: { from: "create", to: "overwrite" } });
  }
  const redirect = asRecordOrEmpty(parsed?.path_redirected);
  const { from, to, via } = redirect;
  if (typeof from === "string" && typeof to === "string" && typeof via === "string") {
    notes.push({ code: "path_redirected", fields: { from, to, via } });
  }
  const tmpWrite = asRecordOrEmpty(parsed?.skill_output_recovery);
  if (typeof tmpWrite.path === "string" && typeof tmpWrite.target === "string") {
    notes.push({
      code: "skill_output_tmp_write",
      fields: { path: tmpWrite.path, target: tmpWrite.target }
    });
  }
  return notes;
}

/** Outcome code of a call the harness answered without running it. */
export const NOT_EXECUTED_CODE = "not_executed";

/** A call that never ran has no fidelity to measure and nothing to retry blindly. */
export function notExecutedOutcome(body: string): ToolOutcome {
  return {
    status: "error",
    error: {
      code: NOT_EXECUTED_CODE,
      message: body.slice(0, graphemeCutIndex(body, ERROR_MESSAGE_CHAR_LIMIT))
    }
  };
}

function looksLikeLegacyError(raw: string): boolean {
  const snippet = raw.trim().slice(0, 200).toLowerCase();
  return (
    looksLikePolicyBlockContent(raw) ||
    snippet.startsWith("<error>") ||
    snippet.startsWith("error:") ||
    (snippet.startsWith("[tool") && snippet.includes("failed"))
  );
}

/**
 * Prefer a readable blocker-first envelope over mid-JSON truncation.
 * Falls back to raw content when the payload has no structured findings.
 */
export function summarizeStructuredFailure(
  parsed: Record<string, unknown> | null,
  rawContent: string
): string {
  if (!parsed) return rawContent;

  const summary = pickSummary(parsed);
  const findings = coerceFindings(parsed.findings);
  if (findings.length > 0) {
    const preview = formatFindingsPreview(findings, { limit: 12 });
    return [summary, preview].filter(Boolean).join("\n");
  }

  const failedChecks = coerceFailedChecks(parsed);
  if (failedChecks.length > 0) {
    const lines = failedChecks.slice(0, 4).map((check) => {
      const name = check.check || "check";
      const output = (check.output ?? "").replace(/\s+/g, " ").trim();
      return output ? `${name}: ${output}` : `${name}: failed`;
    });
    return [summary, ...lines].filter(Boolean).join("\n");
  }

  return asScalarString(parsed.error ?? parsed.message, rawContent);
}

function pickSummary(parsed: Record<string, unknown>): string {
  for (const key of ["summary", "error", "message"] as const) {
    const value = parsed[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const failed = Array.isArray(parsed.failed_checks)
    ? parsed.failed_checks.filter((c): c is string => typeof c === "string")
    : [];
  if (failed.length > 0) return `Failed: ${failed.join(", ")}.`;
  return "";
}

function coerceFindings(value: unknown): RankableFinding[] {
  if (!Array.isArray(value)) return [];
  const out: RankableFinding[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    out.push({
      ...(typeof row.severity === "string" ? { severity: row.severity } : {}),
      ...(typeof row.rule === "string" ? { rule: row.rule } : {}),
      ...(typeof row.message === "string" ? { message: row.message } : {}),
      ...(typeof row.file === "string" ? { file: row.file } : {}),
      ...(typeof row.line === "number" ? { line: row.line } : {}),
      ...(typeof row.hint === "string" ? { hint: row.hint } : {})
    });
  }
  return out;
}

function coerceFailedChecks(
  parsed: Record<string, unknown>
): Array<{ check?: string; output?: string }> {
  if (!Array.isArray(parsed.checks)) return [];
  const failed: Array<{ check?: string; output?: string }> = [];
  for (const item of parsed.checks) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (row.success === false) {
      failed.push({
        ...(typeof row.check === "string" ? { check: row.check } : {}),
        ...(typeof row.output === "string" ? { output: row.output } : {})
      });
    }
  }
  return failed;
}

export function presentToolOutcome(outcome: ToolOutcome): ToolOutcomePresentation {
  if (outcome.status === "error") return { status: "error", error: outcome.error };
  const noted = outcome.notes?.length ? { notes: outcome.notes } : {};
  if (outcome.status === "ok_partial") {
    return { status: "ok_partial", fidelity: outcome.fidelity, ...noted };
  }
  return { status: "ok", ...noted };
}

/**
 * The tool's structured result is the leading JSON object: write tools append
 * advisory text (diagnostics, repair notes) after it, and that suffix is not
 * part of what fidelity measures.
 */
function parseObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trimStart();
  const json = trimmed.startsWith("{") ? (takeJsonValue(trimmed, 0)?.raw ?? trimmed) : trimmed;
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("compatibility-shim.parseObject", error, "probe");
    return null;
  }
}
