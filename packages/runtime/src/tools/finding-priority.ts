/**
 * Blocker-first ranking for structured scan/verify findings.
 *
 * Scan tools accumulate findings in path order; previews and truncation budgets
 * then keep the *head* of that list. Without severity ranking, error-severity
 * blockers (the only ones that fail done-gates) get buried under warnings and
 * vanish from model/GUI evidence. One ranking plane covers every findings list.
 */

/** Free-form severity; `error` ranks first, then `warning`, then `info`. */
export type FindingSeverity = string;

export interface RankableFinding {
  severity?: FindingSeverity;
  rule?: string;
  message?: string;
  file?: string;
  line?: number;
  hint?: string;
}

const SEVERITY_RANK: Record<string, number> = {
  error: 0,
  warning: 1,
  warn: 1,
  info: 2
};

export function severityRank(severity: string | undefined): number {
  if (!severity) return 3;
  return SEVERITY_RANK[severity.toLowerCase()] ?? 3;
}

/** Stable severity sort: errors → warnings → info → unknown. */
export function prioritizeFindings<T extends RankableFinding>(findings: readonly T[]): T[] {
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => {
      const rank = severityRank(a.finding.severity) - severityRank(b.finding.severity);
      return rank !== 0 ? rank : a.index - b.index;
    })
    .map(({ finding }) => finding);
}

/** Rank then take the first `limit` findings (errors survive truncation). */
export function selectPrioritizedFindings<T extends RankableFinding>(
  findings: readonly T[],
  limit: number
): T[] {
  if (limit <= 0) return [];
  return prioritizeFindings(findings).slice(0, limit);
}

/** One-line finding for previews / error envelopes. */
export function formatFindingLine(finding: RankableFinding): string {
  const severity = (finding.severity ?? "info").toLowerCase();
  const rule = finding.rule?.trim() || "finding";
  const where = finding.file
    ? finding.line != null
      ? `${finding.file}:${finding.line}`
      : finding.file
    : undefined;
  const message = (finding.message ?? "").replace(/\s+/g, " ").trim();
  const head = where ? `[${severity}] ${rule} (${where})` : `[${severity}] ${rule}`;
  return message ? `${head}: ${message}` : head;
}

/**
 * Compact blocker-first preview. Errors are always included first so a small
 * budget cannot drop the findings that actually fail the gate.
 */
export function formatFindingsPreview(
  findings: readonly RankableFinding[],
  options: { limit?: number } = {}
): string {
  const limit = options.limit ?? 12;
  return selectPrioritizedFindings(findings, limit).map(formatFindingLine).join("\n");
}
