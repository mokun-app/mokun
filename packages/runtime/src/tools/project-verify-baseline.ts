import path from "node:path";
import { sameFailureAsBaseline } from "../agent/orchestrator/phases/done-check-baseline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectVerifyOptions } from "./project-verifier.js";
import type { ProjectVerifyCheck } from "./project-verify-static-checks.js";
import type { QualitySessionDelta } from "./workspace/workspace-quality-scan.js";

/**
 * Runs `rerun` (this same verification, in another root) on the pre-change tree.
 * `scope` names the options it was called with, so one baseline serves one
 * identical call. `null`: no baseline could be produced.
 */
export type VerifyBaselineRunner = (
  rerun: (root: string) => Promise<string>,
  scope: string
) => Promise<{ raw: string; root: string } | null>;

/**
 * What a session lends its scans: the quality delta and the verify baseline.
 * Declared here, beside the baseline, so hosts can name it without loading
 * the scan tool handlers.
 */
export interface ScanSession {
  sessionDelta?: QualitySessionDelta;
  verifyBaseline?: VerifyBaselineRunner;
}

export interface BaselineAttribution {
  /** Failed checks that fail the same way on the pre-change tree. */
  preexisting: ProjectVerifyCheck[];
  /** A baseline was asked for and could not be produced: failures stand as found. */
  unavailable: boolean;
}

function absolutePathsToRelative(workspaceRoot: string, paths: readonly string[]): string[] {
  return paths.map((p) => (path.isAbsolute(p) ? path.relative(workspaceRoot, p) || "." : p));
}

/**
 * Every failure on the changed tree is compared with the same check on the tree
 * before this session's changes (one rerun of this verification, memoized by the
 * runner): a check that already failed the same way there is pre-existing.
 */
export async function attributeToBaseline(
  failures: readonly ProjectVerifyCheck[],
  options: ProjectVerifyOptions,
  verifyAgain: (options: ProjectVerifyOptions) => Promise<string>
): Promise<BaselineAttribution> {
  if (failures.length === 0 || !options.baseline) return { preexisting: [], unavailable: false };
  const rest: ProjectVerifyOptions = { ...options };
  delete rest.baseline;
  const scope = JSON.stringify({
    paths: rest.paths,
    includeTests: rest.includeTests,
    includeAudit: rest.includeAudit,
    includeQualityScan: rest.includeQualityScan,
    checks: rest.checks,
    profile: rest.profile,
    includeIntegrationCheck: rest.includeIntegrationCheck
  });
  const before = await options.baseline(
    (root) =>
      verifyAgain({
        ...rest,
        workspaceRoot: root,
        ...(rest.paths ? { paths: absolutePathsToRelative(options.workspaceRoot, rest.paths) } : {})
      }),
    scope
  );
  const baselineChecks = before ? parseBaselineChecks(before.raw) : null;
  if (!before || !baselineChecks) return { preexisting: [], unavailable: true };
  const roots = [options.workspaceRoot, before.root];
  return {
    preexisting: failures.filter((failure) =>
      baselineChecks.some(
        (candidate) =>
          candidate.check === failure.check &&
          sameFailureAsBaseline(failure.output, candidate.output, roots)
      )
    ),
    unavailable: false
  };
}

function parseBaselineChecks(raw: string): Array<{ check: string; output: string }> | null {
  try {
    const parsed = JSON.parse(raw) as {
      checks?: Array<{ check?: unknown; success?: unknown; skipped?: unknown; output?: unknown }>;
    };
    if (!Array.isArray(parsed.checks)) return null;
    return parsed.checks.flatMap((entry) =>
      typeof entry.check === "string" &&
      typeof entry.output === "string" &&
      entry.success === false &&
      entry.skipped !== true
        ? [{ check: entry.check, output: entry.output }]
        : []
    );
  } catch (error) {
    noteSuppressedError("project-verifier.parseBaselineChecks", error, "probe");
    return null;
  }
}

/** Pre-existing failures are named apart from the verdict; an unavailable baseline is said once. */
export function describePreexisting(attribution: BaselineAttribution): string {
  if (attribution.unavailable) {
    return " Could not compare with the tree before this session's changes: failures are reported as found.";
  }
  if (attribution.preexisting.length === 0) return "";
  return ` Already failing before this session's changes (reported, not the verdict): ${attribution.preexisting
    .map((check) => check.check)
    .join(", ")}.`;
}
