/**
 * The dependency audit: high and critical advisories of the declared packages.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import {
  declaresPackageDependencies,
  detectPackageManager,
  readPackageJsonShape
} from "../project-tooling-probe.js";
import {
  AUDIT_CEILING_MS,
  SPAWN_TIMEOUT_MS,
  checkDeadline,
  runCommand,
  timedCheck,
  truncateOutput,
  unavailableCheck,
  type LintCheckResult
} from "./check-common.js";
import type { UserCommandOutcome, UserCommandResult } from "../../platform/run-user-command.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export async function runPackageAudit(workspaceRoot: string): Promise<LintCheckResult> {
  return timedCheck("audit", async () => {
    const pkgPath = path.join(workspaceRoot, "package.json");
    if (!existsSync(pkgPath)) {
      return {
        check: "audit",
        success: true,
        skipped: true,
        skipReason: "no package.json",
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }
    const pkg = readPackageJsonShape(workspaceRoot);
    if (!declaresPackageDependencies(pkg)) {
      return {
        check: "audit",
        success: true,
        skipped: true,
        skipReason: "package.json declares no dependencies",
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }
    if (!existsSync(path.join(workspaceRoot, "node_modules"))) {
      return {
        check: "audit",
        success: true,
        skipped: true,
        skipReason: "no node_modules",
        output: "",
        durationMs: 0
      };
    }
    return auditInstalledPackages(workspaceRoot);
  });
}

/** How one package manager is asked for its advisories, and how its report answers. */
interface AuditCommand {
  command: string;
  args: string[];
  read: (result: UserCommandResult) => AuditReport;
}

/** The advisory count of a report, or the error code of a run that produced none. */
type AuditReport = { severe: number } | { noReport: string | null };

const SEVERE = new Set(["high", "critical"]);

interface ReportLine {
  metadata?: { vulnerabilities?: { high?: number; critical?: number } };
  error?: { code?: unknown };
  type?: string;
  data?: { vulnerabilities?: { high?: number; critical?: number } };
  children?: { Severity?: unknown };
}

/** A report printed as one JSON document, or as one JSON value per line. */
function reportLines(stdout: string): ReportLine[] {
  const parse = (text: string): ReportLine[] => {
    try {
      const value: unknown = JSON.parse(text);
      return value && typeof value === "object" ? [value] : [];
    } catch (error) {
      noteSuppressedError("checks.audit.reportLines", error, "probe");
      return [];
    }
  };
  const whole = parse(stdout);
  return whole.length > 0 ? whole : stdout.split("\n").filter(Boolean).flatMap(parse);
}

function severeCount(counts: { high?: number; critical?: number }): number {
  return (counts.high ?? 0) + (counts.critical ?? 0);
}

/** npm and pnpm count the advisories under `metadata`; a failed run has `error` instead. */
function readMetadataReport(result: UserCommandResult): AuditReport {
  const [report] = reportLines(result.stdout);
  const counts = report?.metadata?.vulnerabilities;
  if (counts && !report.error) return { severe: severeCount(counts) };
  const code = report?.error?.code;
  return { noReport: typeof code === "string" ? code : null };
}

/** Yarn 1 ends its report with a summary line; its exit status is a bit mask over all severities. */
function readYarnSummaryReport(result: UserCommandResult): AuditReport {
  const summary = reportLines(result.stdout).find((line) => line.type === "auditSummary");
  const counts = summary?.data?.vulnerabilities;
  return counts ? { severe: severeCount(counts) } : { noReport: null };
}

/** Later Yarn prints one advisory per line (or npm's shape) and exits non-zero when it lists one. */
function readYarnAdvisoryReport(result: UserCommandResult): AuditReport {
  if (result.code === 0) return { severe: 0 };
  const lines = reportLines(result.stdout);
  const severe = lines.filter((line) => SEVERE.has(String(line.children?.Severity))).length;
  return severe > 0 ? { severe } : readMetadataReport(result);
}

/** Yarn 1 and later Yarn spell the audit differently; the installed `yarn` says which it is. */
async function auditCommand(workspaceRoot: string): Promise<AuditCommand | UserCommandOutcome> {
  const pm = detectPackageManager(workspaceRoot);
  if (pm !== "yarn") {
    return {
      command: pm,
      args: ["audit", "--audit-level=high", "--json"],
      read: readMetadataReport
    };
  }
  const version = await runCommand(
    pm,
    ["--version"],
    workspaceRoot,
    checkDeadline("yarn-version", SPAWN_TIMEOUT_MS, AUDIT_CEILING_MS)
  );
  if (version.result?.code !== 0) return version;
  return version.result.stdout.trim().startsWith("1.")
    ? { command: pm, args: ["audit", "--level", "high", "--json"], read: readYarnSummaryReport }
    : {
        command: pm,
        args: ["npm", "audit", "--severity", "high", "--json"],
        read: readYarnAdvisoryReport
      };
}

async function auditInstalledPackages(workspaceRoot: string): Promise<LintCheckResult> {
  const audit = await auditCommand(workspaceRoot);
  if (!("read" in audit)) return unavailableCheck("audit", "audit", audit);
  const outcome = await runCommand(
    audit.command,
    audit.args,
    workspaceRoot,
    checkDeadline("audit", SPAWN_TIMEOUT_MS, AUDIT_CEILING_MS)
  );
  const result = outcome.result;
  if (!result) return unavailableCheck("audit", "audit", outcome);
  const report = audit.read(result);
  const output = truncateOutput(`${result.stdout}\n${result.stderr}`.trim());
  if ("noReport" in report) {
    const why = report.noReport ? ` (${report.noReport})` : "";
    return {
      check: "audit",
      success: true,
      skipped: true,
      skipReason: `audit: ${audit.command} produced no advisory report${why}`,
      unavailable: true,
      output,
      durationMs: 0
    };
  }
  return {
    check: "audit",
    success: report.severe === 0,
    output:
      report.severe === 0
        ? output || "(clean)"
        : `${report.severe} high/critical advisories.\n${output}`,
    durationMs: 0
  };
}
