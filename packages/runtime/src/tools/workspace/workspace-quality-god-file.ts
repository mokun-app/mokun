/**
 * The god-file rule: the line budgets, the session evidence that decides its
 * severity, and the finding.
 */

import { isTestFilePath } from "../../workspace/workspace-scan-utils.js";
import type { QualityFinding, QualitySeverity } from "./workspace-quality-finding.js";

/**
 * Smell at 400+; session-delta error at 650+ — always model-visible as an explicit line budget.
 * @provenance contract
 */
export const GOD_FILE_SMELL_LINES = 400;
// @provenance contract
export const GOD_FILE_ERROR_LINES = 650;

/**
 * Session evidence for quality severity.
 * God-file size is a suggestion everywhere except an explicitly requested
 * quality/refactor pass (`qualityPassRequested`). Safety rules (eval, secrets)
 * are not gated here — they stay errors regardless of session delta.
 */
export interface QualitySessionDelta {
  createdPaths?: readonly string[];
  modifiedPaths?: readonly string[];
  baselineLineCountByPath?: Readonly<Record<string, number>>;
  qualityPassRequested?: boolean;
}

export function normalizeQualityRelPath(rel: string): string {
  return rel.replace(/\\/g, "/").replace(/^\.\//, "");
}

function toBaselineRecord(
  raw: ReadonlyMap<string, number> | Readonly<Record<string, number>> | undefined
): Record<string, number> {
  if (!raw) return {};
  const entries: Array<[string, number]> = Symbol.iterator in raw ? [...raw] : Object.entries(raw);
  return Object.fromEntries(entries.map(([k, v]) => [normalizeQualityRelPath(k), v]));
}

export function buildQualitySessionDelta(input: {
  createdPaths?: Iterable<string>;
  modifiedPaths?: Iterable<string>;
  baselineLineCountByPath?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  qualityPassRequested?: boolean;
}): QualitySessionDelta {
  return {
    createdPaths: [...(input.createdPaths ?? [])].map(normalizeQualityRelPath),
    modifiedPaths: [...(input.modifiedPaths ?? [])].map(normalizeQualityRelPath),
    baselineLineCountByPath: toBaselineRecord(input.baselineLineCountByPath),
    ...(input.qualityPassRequested ? { qualityPassRequested: true } : {})
  };
}

/**
 * True when a 650+ JS/TS god-file fails the error channel (Done-deny).
 *
 * Brownfield fail-open: line-count is a
 * maintainability smell, not a correctness gate. A real, already-running
 * project routinely carries 650+ files; touching one must not turn a working
 * tree into a wall, and a plan-shaped build must not guess at the threshold
 * through four verify rounds. The finding always renders as a model-visible
 * suggestion with the exact budget — the only error left is an explicit
 * quality-pass ask, where the user asked for this exact fight.
 */
export function godFileErrorArmed(input: {
  rel: string;
  lineCount: number;
  delta?: QualitySessionDelta;
}): boolean {
  if (input.lineCount < GOD_FILE_ERROR_LINES) return false;
  return input.delta?.qualityPassRequested === true;
}

export function resolveGodFileSeverity(input: {
  lineCount: number;
  isTest: boolean;
  isJsTsFamily: boolean;
  rel: string;
  delta?: QualitySessionDelta;
}): QualitySeverity {
  if (
    input.lineCount >= GOD_FILE_ERROR_LINES &&
    !input.isTest &&
    input.isJsTsFamily &&
    godFileErrorArmed({
      rel: input.rel,
      lineCount: input.lineCount,
      ...(input.delta ? { delta: input.delta } : {})
    })
  ) {
    return "error";
  }
  // Suggestion severity: the finding always names the budget (see scanGodFile)
  // so a build can shed lines to the limit without a Done wall — brownfield or
  // not.
  return "warning";
}

export function countLines(content: string): number {
  if (!content) return 0;
  return content.split(/\r?\n/).length;
}

export function scanGodFile(
  rel: string,
  content: string,
  delta?: QualitySessionDelta
): QualityFinding[] {
  const lines = countLines(content);
  const isTest = isTestFilePath(rel);
  if (lines < GOD_FILE_SMELL_LINES) return [];

  // Hard "error" at 650+ is a TS/JS maintainability gate — only when the user
  // asked for a quality pass. Every other case (created this session, grown
  // across the threshold, or long-standing brownfield) is a suggestion with the
  // exact budget spelled out: the model must never have to reverse-engineer the
  // limit from repeated failing verifications.
  const isJsTsFamily = /\.(?:[cm]?[jt]sx?|svelte|vue)$/i.test(rel);
  const severity = resolveGodFileSeverity({
    lineCount: lines,
    isTest,
    isJsTsFamily,
    rel,
    ...(delta ? { delta } : {})
  });
  const shed = lines - GOD_FILE_ERROR_LINES;
  const overLimit = shed > 0 ? ` ${shed} over the ${GOD_FILE_ERROR_LINES}-line error budget.` : "";
  return [
    {
      severity,
      file: rel,
      rule: "god-file",
      message:
        `File has ${lines} lines — likely too large for a single module.${overLimit} ` +
        `Limit: ${GOD_FILE_SMELL_LINES} (smell) / ${GOD_FILE_ERROR_LINES} (error budget; ${severity === "error" ? "active" : "advisory"}).`,
      hint:
        severity === "error"
          ? `A quality pass was requested. Split into focused modules (components, services, hooks, types, config); shed at least ${shed} lines. Re-export from a thin barrel if needed.`
          : `Suggestion, not a Done blocker. Split into focused modules (components, services, hooks, types, config) and shed ${Math.max(0, shed)} lines to reach ${GOD_FILE_ERROR_LINES}. A thin re-export barrel is fine.`
    }
  ];
}
