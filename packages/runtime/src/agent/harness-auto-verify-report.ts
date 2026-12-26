// ── Auto verify report ──────────────────────────────────────────────────────
// The report the model reads and when its failures count as resolved.
import { type EvidenceLedger, recordCountsAsPass } from "./evidence/evidence-ledger.js";
import type { AutoVerifyCheckResult, HarnessAutoVerifyReport } from "./harness-auto-verify.js";
import { latestEvidenceOutcome } from "./qa-gate.js";
import type { AutoVerifyMilestone } from "./harness-check-plan.js";
import { buildRepairPacket } from "./repair-packet.js";

/**
 * Channel-owned resolution for a control that lists failed auto-verify checks:
 * resolved once every failing (check, subject) pair has newer passing evidence
 * in the ledger — from any producer (post-write auto-verify, a
 * `workspace_verify_project` call, the next final verify). Keyed per subject
 * like the done gate's evidence identity: a pass scoped to one file must not
 * retire a failure that still stands on another. The failing subjects are the
 * latest failing record's subject for that check; a subject-less record falls
 * back to the check's latest outcome. Pure read; evaluated each turn.
 */
export function autoVerifyFailuresResolvedPredicate(
  ledger: EvidenceLedger | undefined,
  failed: ReadonlyArray<Pick<AutoVerifyCheckResult, "check">>
): () => boolean {
  const checks = [...new Set(failed.map((result) => result.check))];
  const failingSubjects = new Map(
    checks.map((check) => [check, latestFailingSubjects(ledger, check)] as const)
  );
  return () =>
    checks.length > 0 &&
    checks.every((check) => {
      const subjects = failingSubjects.get(check) ?? [];
      if (subjects.length === 0) {
        const latest = latestEvidenceOutcome(ledger, check);
        return latest !== null && recordCountsAsPass(latest);
      }
      return subjects.every((subject) => latestPassesForSubject(ledger, check, subject));
    });
}

function latestFailingSubjects(ledger: EvidenceLedger | undefined, check: string): string[] {
  let latest: { subject: string[]; at: number } | null = null;
  for (const record of ledger?.all() ?? []) {
    if (record.checkId !== check || recordCountsAsPass(record) || record.outcome === "skip")
      continue;
    if (!latest || record.at >= latest.at) latest = { subject: record.subject, at: record.at };
  }
  return latest ? [...latest.subject] : [];
}

/** Latest outcome among records of `check` whose subject covers `subject`. */
function latestPassesForSubject(
  ledger: EvidenceLedger | undefined,
  check: string,
  subject: string
): boolean {
  let latest: { passing: boolean; at: number } | null = null;
  for (const record of ledger?.all() ?? []) {
    if (record.checkId !== check || !record.subject.includes(subject)) continue;
    if (!latest || record.at >= latest.at) {
      latest = { passing: recordCountsAsPass(record), at: record.at };
    }
  }
  return latest?.passing === true;
}

export function formatAutoVerifyReport(report: HarnessAutoVerifyReport): string {
  const lines = [
    `[AUTO VERIFY — ${report.milestone}] Mokun ran verification in-process (no tool call needed).`,
    ""
  ];

  for (const result of report.results) {
    const status = result.skipped
      ? result.notChecked
        ? "NOT CHECKED"
        : "SKIP"
      : result.success
        ? "PASS"
        : "FAIL";
    lines.push(`${result.check}: ${status} — ${result.summary}`);
    for (const finding of result.findings) {
      const where = finding.file ? ` (${finding.file})` : "";
      lines.push(`  - ${finding.message}${where}`);
    }
    if (result.skipped) {
      for (const part of result.notChecked ?? []) lines.push(`  - ${part.check}: ${part.reason}`);
    }
  }

  lines.push("");
  if (report.allPassed) {
    const skipped = report.results.filter((r) => r.skipped && !r.notChecked);
    if (skipped.length > 0) {
      lines.push(
        "Product checks passed. Browser verify was unavailable because of Mokun infrastructure; no project dependency is implicated."
      );
    } else if (report.results.some((r) => r.notChecked)) {
      lines.push("No check failed; what is marked NOT CHECKED stays unverified.");
    } else {
      lines.push(
        "All automated checks passed; harness verification is complete for this milestone."
      );
    }
  } else {
    // Repair packet stays on report.repairPacket for the structured
    // verification-enablement plane — do not append a second imperative JSON
    // command layer for the model here.
    const failed = report.results.filter((r) => !r.skipped && !r.success);
    if (failed[0]) {
      lines.push(`Primary failure: ${failed[0].check}. The cited evidence remains unresolved.`);
    }
  }

  return lines.join("\n");
}

export function reportOf(
  milestone: AutoVerifyMilestone,
  results: AutoVerifyCheckResult[]
): HarnessAutoVerifyReport {
  const report: HarnessAutoVerifyReport = {
    milestone,
    results,
    allPassed: results.every((result) => result.success),
    message: "",
    repairPacket: buildRepairPacket(results.filter((r) => !r.skipped))
  };
  report.message = formatAutoVerifyReport(report);
  return report;
}
