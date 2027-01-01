import { existsSync } from "node:fs";
import path from "node:path";
import { phrase } from "../display-catalog/render-phrase.js";
import { formatFindingsPreview } from "./finding-priority.js";
import { gitChangedFiles } from "../workspace/workspace-scan-utils.js";
import { runNodeSyntaxCheck, untransformedScripts } from "./checks/node-syntax.js";
import { runProjectChecks } from "./linter-runner.js";
import {
  parseIntegrationCheckSuccess,
  workspaceIntegrationCheck
} from "./workspace/workspace-integration-check.js";
import { isMinimalPackageJsonForTooling, readPackageJsonShape } from "./project-tooling-probe.js";
import {
  attributeToBaseline,
  describePreexisting,
  type VerifyBaselineRunner
} from "./project-verify-baseline.js";
import { judgeUnrunTests, type UnrunTestVerdict } from "./project-test-definition.js";
import {
  HEURISTIC_CHECKS,
  MIN_EXECUTED_CHECKS_FOR_FULL_PASS,
  RUNNABLE_CHECK_RE,
  checkEntry,
  composeVerifySummary,
  describeCutChecks,
  describeNotes,
  failureFinding,
  failureNote,
  isTestNotRun,
  verificationGaps
} from "./project-verify-result.js";
import {
  resolveRequestedChecks,
  runRequestedStaticChecks,
  type ProjectVerifyCheck,
  type ProjectVerifyCheckId,
  type ProjectVerifyProfile
} from "./project-verify-static-checks.js";
import { runStackRunnableChecks } from "./runnable-gate.js";
import { reportToolProgress } from "../display-catalog/tool-progress.js";
import { workspaceQualityScan } from "./workspace/workspace-quality-scan.js";
import { type QualitySessionDelta } from "./workspace/workspace-quality-god-file.js";
import {
  isVanillaStaticWebWorkspace,
  listHtmlLinkedScripts,
  packageJsonImpliesNodeApp
} from "./vanilla-web-project.js";

export interface ProjectVerifyOptions {
  workspaceRoot: string;
  paths?: string[];
  includeTests?: boolean;
  includeAudit?: boolean;
  includeQualityScan?: boolean;
  /** Run one or more canonical static QA checks through this frontdoor. */
  checks?: readonly ProjectVerifyCheckId[];
  /** `full` adds every applicable static QA check to the project checks. */
  profile?: ProjectVerifyProfile;
  /** Avoid duplicate integration when an explicit integration/smoke check owns it. */
  includeIntegrationCheck?: boolean;
  sessionDelta?: QualitySessionDelta;
  /** Compares failures with the tree before this session's changes (`verifyBaselineRunner`). */
  baseline?: VerifyBaselineRunner;
}

async function runQualityScanCheck(
  workspaceRoot: string,
  paths: ProjectVerifyOptions["paths"],
  sessionDelta: ProjectVerifyOptions["sessionDelta"]
): Promise<ProjectVerifyCheck> {
  reportToolProgress({ activity: phrase("progress.scanning_code_quality") });
  const qualityRaw = await workspaceQualityScan({
    workspaceRoot,
    ...(paths ? { paths } : {}),
    maxFiles: 80,
    ...(sessionDelta ? { sessionDelta } : {})
  });
  try {
    const quality = JSON.parse(qualityRaw) as {
      success: boolean;
      summary: string;
      findings?: Array<{
        rule: string;
        message: string;
        severity: string;
        file?: string;
        line?: number;
      }>;
    };
    // Prefer errors in the short verify preview — an unsorted head can show
    // only warnings while the summary claims "N error(s)".
    const findingsPreview = formatFindingsPreview(quality.findings ?? [], { limit: 8 });
    return {
      check: "quality-scan",
      success: quality.success,
      output: [quality.summary, findingsPreview].filter(Boolean).join("\n")
    };
  } catch {
    return {
      check: "quality-scan",
      success: false,
      output: "Quality scan failed to parse results."
    };
  }
}

/**
 * Applicable checks self-skip (no tsconfig → typecheck skipped, etc.). Always run
 * them so static JS projects get node-syntax instead of an empty lint block.
 */
async function runLintChecks(
  options: ProjectVerifyOptions,
  vanillaStatic: boolean
): Promise<ProjectVerifyCheck[]> {
  const { workspaceRoot, paths, includeTests = true, includeAudit = true } = options;
  const checkPaths =
    paths ??
    (vanillaStatic
      ? ((await listHtmlLinkedScripts(workspaceRoot))?.scripts ?? undefined)
      : undefined);
  return runProjectChecks({
    workspaceRoot,
    ...(checkPaths ? { paths: checkPaths } : {}),
    ...(paths?.length ? { testPaths: paths } : {}),
    includeTests,
    includeAudit
  });
}

/** The page's own scripts: a syntax check unless one already ran, then their cross-file integration. */
async function runVanillaScriptChecks(
  workspaceRoot: string,
  scripts: string[],
  needsSyntaxCheck: boolean
): Promise<ProjectVerifyCheck[]> {
  const out: ProjectVerifyCheck[] = [];
  if (needsSyntaxCheck) out.push(await runNodeSyntaxCheck(workspaceRoot, scripts));
  reportToolProgress({ activity: phrase("progress.checking_script_integration") });
  const integrationRaw = await workspaceIntegrationCheck(workspaceRoot, {
    paths: scripts,
    max_files: 80
  });
  out.push({
    check: "integration",
    success: parseIntegrationCheckSuccess(integrationRaw),
    output: integrationRaw.slice(0, 1_800)
  });
  return out;
}

interface PartialVerdictFacts {
  workspaceRoot: string;
  checks: readonly ProjectVerifyCheck[];
  executed: readonly ProjectVerifyCheck[];
  skipped: readonly ProjectVerifyCheck[];
  failureCount: number;
  vanillaStatic: boolean;
  scaffoldPackageOnly: boolean;
}

/** A pass needs enough checks that really ran: too few, or a skipped build / run / test check, is partial. */
function isPartialVerdict(facts: PartialVerdictFacts): boolean {
  const { workspaceRoot, checks, executed } = facts;
  const gaps = verificationGaps(facts.skipped);
  const hasPackageJson = existsSync(path.join(workspaceRoot, "package.json"));
  const tooFewExecuted =
    executed.length > 0 && executed.length < MIN_EXECUTED_CHECKS_FOR_FULL_PASS && gaps.length >= 2;
  // Scaffold package.json on a static HTML / scratch workspace must not force
  // a "partial / install deps" fail when tooling checks correctly skipped.
  return (
    executed.length === 0 ||
    checks.some(isTestNotRun) ||
    checks.some((c) => c.skipped && RUNNABLE_CHECK_RE.test(c.check)) ||
    (!facts.vanillaStatic &&
      !facts.scaffoldPackageOnly &&
      hasPackageJson &&
      (tooFewExecuted || (gaps.length > 0 && executed.length <= 1 && facts.failureCount === 0)))
  );
}

/**
 * Partial only because the tests cannot run here: without the test check the
 * verdict would be a pass, and nothing else was stopped before it could judge.
 * A test run cut by its deadline could have run, so it is not this case.
 */
function unrunTestsAreTheOnlyGap(facts: PartialVerdictFacts): boolean {
  if (!facts.checks.some(isTestNotRun) || facts.skipped.some((check) => check.cut)) return false;
  const others = (checks: readonly ProjectVerifyCheck[]): ProjectVerifyCheck[] =>
    checks.filter((check) => !isTestNotRun(check));
  return !isPartialVerdict({
    ...facts,
    checks: others(facts.checks),
    skipped: others(facts.skipped)
  });
}

/** What the test check says about the work; null when this verification has none to judge. */
async function judgeTestCheck(
  options: ProjectVerifyOptions,
  checks: readonly ProjectVerifyCheck[]
): Promise<UnrunTestVerdict | null> {
  const test = checks.find((check) => check.check === "test");
  if (!test || (test.skipped && !isTestNotRun(test))) return null;
  return judgeUnrunTests({
    workspaceRoot: options.workspaceRoot,
    tests: test.skipped ? "unrun" : "ran",
    writtenFiles: [
      ...(options.sessionDelta?.createdPaths ?? []),
      ...(options.sessionDelta?.modifiedPaths ?? [])
    ],
    baseline: options.baseline
  });
}

/** Every check this request runs, in order, with the two facts about the folder the verdict needs. */
async function collectVerifyChecks(
  options: ProjectVerifyOptions,
  selectedChecks: readonly ProjectVerifyCheckId[]
): Promise<{
  checks: ProjectVerifyCheck[];
  vanillaStatic: boolean;
  scaffoldPackageOnly: boolean;
}> {
  const {
    workspaceRoot,
    paths,
    includeQualityScan = true,
    includeIntegrationCheck: includeIntegrationCheckOption = true
  } = options;

  const checks: ProjectVerifyCheck[] = [];
  const hasExplicitQuality = selectedChecks.includes("quality");
  const hasExplicitIntegration = selectedChecks.includes("integration");
  const hasExplicitWebSmoke = selectedChecks.includes("web_smoke");
  const htmlHints = (paths ?? []).filter((p) => /\.html?$/i.test(p));
  const vanillaStatic = await isVanillaStaticWebWorkspace(workspaceRoot, {
    ...(htmlHints.length > 0 ? { htmlHints } : {})
  });
  const pkgShape = readPackageJsonShape(workspaceRoot);
  const scaffoldPackageOnly =
    !packageJsonImpliesNodeApp(pkgShape) && isMinimalPackageJsonForTooling(pkgShape);

  checks.push(...(await runLintChecks(options, vanillaStatic)));

  if (includeQualityScan && !hasExplicitQuality) {
    checks.push(await runQualityScanCheck(workspaceRoot, paths, options.sessionDelta));
  }

  reportToolProgress({ activity: phrase("progress.checking_project_runs") });
  const changedForScope = paths?.length ? paths : await gitChangedFiles(workspaceRoot);
  const runnableChecks = await runStackRunnableChecks(workspaceRoot, changedForScope);
  for (const result of runnableChecks) {
    checks.push(result);
  }

  const linked = await listHtmlLinkedScripts(workspaceRoot);
  const vanillaScripts = linked?.scripts ?? [];
  const alreadyHasSyntax = checks.some((c) => c.check === "node-syntax" && !c.skipped);
  if (
    vanillaScripts.length > 0 &&
    includeIntegrationCheckOption &&
    !hasExplicitIntegration &&
    !hasExplicitWebSmoke
  ) {
    checks.push(
      ...(await runVanillaScriptChecks(workspaceRoot, vanillaScripts, !alreadyHasSyntax))
    );
  }

  const plainScripts = untransformedScripts(workspaceRoot, changedForScope);
  if (plainScripts.length > 0 && !checks.some((c) => c.check === "node-syntax")) {
    checks.push(await runNodeSyntaxCheck(workspaceRoot, plainScripts));
  }

  if (selectedChecks.length > 0) {
    checks.push(
      ...(await runRequestedStaticChecks(
        workspaceRoot,
        selectedChecks,
        paths,
        options.sessionDelta
      ))
    );
  }
  return { checks, vanillaStatic, scaffoldPackageOnly };
}

interface VerifyReportParts {
  success: boolean;
  partial: boolean;
  onlyTestsUnrun: boolean;
  selectedChecks: readonly ProjectVerifyCheckId[];
  summary: string;
  checks: readonly ProjectVerifyCheck[];
  executed: readonly ProjectVerifyCheck[];
  skipped: readonly ProjectVerifyCheck[];
  failures: readonly ProjectVerifyCheck[];
  notes: ProjectVerifyCheck[];
  attribution: Awaited<ReturnType<typeof attributeToBaseline>>;
}

function renderVerifyReport(parts: VerifyReportParts): string {
  const { success, partial, onlyTestsUnrun, selectedChecks, summary } = parts;
  const { checks, executed, skipped, failures, notes, attribution } = parts;
  return JSON.stringify({
    success,
    partial,
    ...(onlyTestsUnrun ? { unrun_tests_only: true } : {}),
    ...(selectedChecks.length > 0 ? { requested_checks: selectedChecks } : {}),
    summary,
    check_count: executed.length,
    executed_count: executed.length,
    skipped_count: skipped.length,
    skipped_checks: skipped.map((c) => c.check),
    failed_checks: failures.map((f) => f.check),
    findings: failures.map(failureFinding),
    ...(attribution.preexisting.length > 0
      ? { preexisting_failures: attribution.preexisting.map(failureNote) }
      : {}),
    ...(attribution.unavailable ? { baseline_unavailable: true } : {}),
    ...(notes.length > 0 ? { notes: notes.map(failureNote) } : {}),
    checks: checks.map(checkEntry)
  });
}

export async function workspaceProjectVerify(options: ProjectVerifyOptions): Promise<string> {
  const { workspaceRoot, paths, checks: requestedChecks, profile } = options;

  const selectedChecks = await resolveRequestedChecks(
    requestedChecks,
    profile,
    workspaceRoot,
    paths
  );
  const { checks, vanillaStatic, scaffoldPackageOnly } = await collectVerifyChecks(
    options,
    selectedChecks
  );

  const executed = checks.filter((c) => !c.skipped);
  const skipped = checks.filter((c) => c.skipped);
  const unsuccessful = executed.filter((c) => !c.success);
  const factFailures = unsuccessful.filter((c) => !HEURISTIC_CHECKS.has(c.check));
  const notes = unsuccessful.filter((c) => HEURISTIC_CHECKS.has(c.check));
  const attribution = await attributeToBaseline(factFailures, options, (again) =>
    workspaceProjectVerify(again)
  );
  const failures = factFailures.filter((c) => !attribution.preexisting.includes(c));
  for (const check of attribution.preexisting) check.preexisting = true;
  const partial = isPartialVerdict({
    workspaceRoot,
    checks,
    executed,
    skipped,
    failureCount: failures.length,
    vanillaStatic,
    scaffoldPackageOnly
  });
  const success = failures.length === 0 && !partial;
  const tests = await judgeTestCheck(options, checks);
  const onlyTestsUnrun =
    tests?.machines === true &&
    partial &&
    factFailures.length === 0 &&
    !attribution.unavailable &&
    unrunTestsAreTheOnlyGap({
      workspaceRoot: options.workspaceRoot,
      checks,
      executed,
      skipped,
      failureCount: failures.length,
      vanillaStatic,
      scaffoldPackageOnly
    });
  const summary =
    composeVerifySummary({ failures, partial, executed, skipped }) +
    describePreexisting(attribution) +
    describeNotes(notes) +
    describeCutChecks(skipped) +
    (tests?.definitionPending
      ? " The test definition was changed earlier in this project and has not run since."
      : "");

  return renderVerifyReport({
    success,
    partial,
    onlyTestsUnrun,
    selectedChecks,
    summary,
    checks,
    executed,
    skipped,
    failures,
    notes,
    attribution
  });
}
