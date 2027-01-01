/**
 * The verdict of `workspace_verify_project`: which failures are facts and which are pattern
 * notes, the summary sentences, and the JSON shapes of findings and per-check entries.
 */
import { truncateStart, truncate } from "../utils/text-utils.js";
import {
  PROJECT_VERIFY_TOOL_NAMES,
  type ProjectVerifyCheck
} from "./project-verify-static-checks.js";

export interface ProjectVerifyParsed {
  success: boolean;
  partial: boolean;
  summary: string;
  executed_count: number;
  skipped_count: number;
  failed_checks: string[];
}

export const MIN_EXECUTED_CHECKS_FOR_FULL_PASS = 2;

/**
 * Pattern scans and compile errors in template files report; only facts about the tree (build, typecheck, tests,
 * syntax, runnable, integration, supply chain) decide `success`.
 */
export const HEURISTIC_CHECKS: ReadonlySet<string> = new Set([
  "quality-scan",
  "python-compile-other",
  PROJECT_VERIFY_TOOL_NAMES.quality,
  PROJECT_VERIFY_TOOL_NAMES.consistency,
  PROJECT_VERIFY_TOOL_NAMES.contract,
  PROJECT_VERIFY_TOOL_NAMES.perf,
  PROJECT_VERIFY_TOOL_NAMES.asset_integration
]);

export function parseProjectVerifyResult(raw: string): ProjectVerifyParsed {
  try {
    const parsed = JSON.parse(raw) as {
      success?: boolean;
      partial?: boolean;
      summary?: string;
      executed_count?: number;
      skipped_count?: number;
      failed_checks?: string[];
    };
    return {
      success: parsed.success === true,
      partial: parsed.partial === true,
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      executed_count: typeof parsed.executed_count === "number" ? parsed.executed_count : 0,
      skipped_count: typeof parsed.skipped_count === "number" ? parsed.skipped_count : 0,
      failed_checks: Array.isArray(parsed.failed_checks) ? parsed.failed_checks : []
    };
  } catch {
    return {
      success: false,
      partial: false,
      summary: "Could not parse verification result.",
      executed_count: 0,
      skipped_count: 0,
      failed_checks: []
    };
  }
}

/** Checks that build or run the project: one skipped means the verdict is partial, never a pass. */
export const RUNNABLE_CHECK_RE =
  /^(?:runnable-roots-truncated|xcode-projects-truncated|xcodebuild(?::.+)?|swift-build|cargo-build|go-build|python-compile|django-check|prisma-validate|next-build)$/;

/** The project has tests and none of them ran: its verdict is never a plain pass. */
export function isTestNotRun(check: ProjectVerifyCheck): boolean {
  return check.check === "test" && check.skipped === true && check.unavailable === true;
}

/** Skipped although the project has something for it to check; a check that does not apply is no gap. */
export function verificationGaps(skipped: readonly ProjectVerifyCheck[]): ProjectVerifyCheck[] {
  return skipped.filter((check) => !check.notApplicable);
}

export function composeVerifySummary(input: {
  failures: readonly ProjectVerifyCheck[];
  partial: boolean;
  executed: readonly ProjectVerifyCheck[];
  skipped: readonly ProjectVerifyCheck[];
}): string {
  const { failures, partial, executed, skipped } = input;
  if (failures.length > 0) {
    return `Project verification failed: ${failures.map((f) => f.check).join(", ")}.`;
  }
  if (!partial) {
    return `Project verification passed (${executed.length} check(s), ${skipped.length} skipped).`;
  }
  const untested = skipped.find(isTestNotRun);
  const noTestRan = untested ? `no test ran (${untested.skipReason ?? "unavailable"})` : "";
  const incompleteRunnable = skipped.filter((check) => RUNNABLE_CHECK_RE.test(check.check));
  if (incompleteRunnable.length > 0) {
    return `Project verification partial — runnable checks skipped: ${incompleteRunnable
      .map((check) => `${check.check}${check.skipReason ? ` (${check.skipReason})` : ""}`)
      .join(", ")}.${noTestRan ? ` Also ${noTestRan}.` : ""}`;
  }
  if (noTestRan) return `Project verification partial — ${noTestRan}.`;
  const gaps = verificationGaps(skipped);
  const unavailable = gaps.filter((check) => !check.cut);
  if (gaps.length > 0 && unavailable.length === 0) {
    return `Project verification partial — only ${executed.length} check(s) ran; the others were cut by their time limit.`;
  }
  return executed.length === 0
    ? "Project verification partial — no checks ran successfully; configure applicable checks or install required tooling."
    : `Project verification partial — only ${executed.length} check(s) ran; not checked: ${unavailable
        .map((check) => `${check.check} (${check.skipReason ?? "unavailable"})`)
        .join(", ")}.`;
}

/** Checks the deadline ended: not a finding and not a pass, so they are named apart from the verdict. */
export function describeCutChecks(skipped: readonly ProjectVerifyCheck[]): string {
  const cut = skipped.filter((check) => check.cut);
  if (cut.length === 0) return "";
  return ` Not checked (stopped by its time limit, no findings either way): ${cut
    .map((check) => `${check.check} (${check.cut})`)
    .join(", ")}.`;
}

/** Heuristic scan results: named in the summary, never counted as a failure. */
export function describeNotes(notes: readonly ProjectVerifyCheck[]): string {
  if (notes.length === 0) return "";
  return ` Scan notes (pattern matches, not build facts — judge them, they do not fail the verdict): ${notes
    .map((n) => n.check)
    .join(", ")}.`;
}

export function failureNote(c: ProjectVerifyCheck): { check: string; message: string } {
  return { check: c.check, message: truncate(c.output.replace(/\s+/g, " ").trim(), 220, "") };
}

/** A failed check as a finding; a log-shaped check names its verdict, never a file picked out of the log. */
export function failureFinding(f: ProjectVerifyCheck): {
  severity: "error";
  message: string;
  file?: string;
} {
  const file = f.evidence ? undefined : extractPathFromVerifyOutput(f.output);
  const detail = (f.evidence || truncate(f.output.replace(/\s+/g, " ").trim(), 220, "")).trim();
  return {
    severity: "error",
    message: detail ? `${f.check}: ${detail}` : `${f.check} failed`,
    ...(file ? { file } : {})
  };
}

export function checkEntry(c: ProjectVerifyCheck): Record<string, unknown> {
  return {
    check: c.check,
    success: c.success,
    ...(c.skipped
      ? {
          skipped: true,
          skipReason: c.skipReason,
          ...(c.unavailable ? { unavailable: true } : {}),
          ...(c.notApplicable ? { notApplicable: true } : {})
        }
      : {}),
    ...(c.cut ? { cut: c.cut } : {}),
    ...(c.preexisting ? { preexisting: true } : {}),
    ...(c.evidence ? { evidence: c.evidence } : {}),
    output: c.evidence ? truncateStart(c.output, 1_800) : truncate(c.output, 1_800, "")
  };
}

function extractPathFromVerifyOutput(output: string): string | undefined {
  const tsc = output.match(/(?:^|[\s"'`(])([A-Za-z0-9_./@-]+\.[A-Za-z0-9]+)\(\d+,\d+\)/);
  if (tsc?.[1]) return tsc[1];
  const pathLike = output.match(
    /(?:^|[\s])((?:src|app|lib|packages|components)\/[A-Za-z0-9_./@-]+\.[A-Za-z0-9]+)/
  );
  return pathLike?.[1];
}
