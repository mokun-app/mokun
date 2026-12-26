/**
 * The canonical static QA checks behind `workspace_verify_project`: which ones a request
 * selects, and running them with one `ProjectVerifyCheck` per check.
 */
import { workspaceContractCheck } from "../agent/contracts/index.js";
import { phrase } from "../display-catalog/render-phrase.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { workspaceAssetIntegrationCheck } from "./workspace/workspace-asset-integration-check.js";
import { workspaceConsistencyCheck } from "./workspace/workspace-consistency-check.js";
import { workspaceEnvironmentCheck } from "./workspace/workspace-environment-check.js";
import { workspaceIntegrationCheck } from "./workspace/workspace-integration-check.js";
import { workspacePackageSecurityCheck } from "./workspace/workspace-package-security-check.js";
import { workspacePerfScan } from "./workspace/workspace-perf-scan.js";
import { workspaceQualityScan } from "./workspace/workspace-quality-scan.js";
import { type QualitySessionDelta } from "./workspace/workspace-quality-god-file.js";
import { workspaceWebSmoke } from "./workspace/workspace-web-smoke.js";
import { detectHtmlEntry } from "./workspace/workspace-static-serve.js";
import { reportToolProgress } from "../display-catalog/tool-progress.js";

export const PROJECT_VERIFY_CHECK_IDS = [
  "consistency",
  "contract",
  "quality",
  "perf",
  "integration",
  "asset_integration",
  "web_smoke",
  "package_security",
  "environment"
] as const;

export type ProjectVerifyCheckId = (typeof PROJECT_VERIFY_CHECK_IDS)[number];
export type ProjectVerifyProfile = "default" | "full";

const STATIC_PROFILE_CHECKS: readonly ProjectVerifyCheckId[] = PROJECT_VERIFY_CHECK_IDS;
export const PROJECT_VERIFY_TOOL_NAMES: Record<ProjectVerifyCheckId, string> = {
  consistency: "workspace_consistency_check",
  contract: "workspace_contract_check",
  quality: "workspace_quality_scan",
  perf: "workspace_perf_scan",
  integration: "workspace_integration_check",
  asset_integration: "workspace_asset_integration_check",
  web_smoke: "workspace_web_smoke",
  package_security: "workspace_package_security_check",
  environment: "workspace_environment_check"
};

/**
 * A profile selects every check whose precondition holds on disk: `web_smoke`
 * serves an HTML entry, so a project without one is not asked to have it. Checks
 * the model names itself are always run.
 */
export async function resolveRequestedChecks(
  checks: readonly ProjectVerifyCheckId[] | undefined,
  profile: ProjectVerifyProfile | undefined,
  workspaceRoot: string,
  paths: readonly string[] | undefined
): Promise<ProjectVerifyCheckId[]> {
  const fromProfile = profile === "full";
  const htmlHint = paths?.find((p) => /\.html?$/i.test(p));
  const selected =
    fromProfile && !(await detectHtmlEntry(workspaceRoot, htmlHint))
      ? STATIC_PROFILE_CHECKS.filter((check) => check !== "web_smoke")
      : fromProfile
        ? STATIC_PROFILE_CHECKS
        : (checks ?? []);
  const allowed = new Set<ProjectVerifyCheckId>(PROJECT_VERIFY_CHECK_IDS);
  return [...new Set(selected)].filter((check): check is ProjectVerifyCheckId =>
    allowed.has(check)
  );
}

async function hasWebSmokeTarget(
  workspaceRoot: string,
  paths: readonly string[] | undefined
): Promise<boolean> {
  const htmlHint = paths?.find((p) => /\.html?$/i.test(p));
  return (await detectHtmlEntry(workspaceRoot, htmlHint)) !== null;
}

function parseCheckSuccess(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { success?: unknown }).success === true;
  } catch (error) {
    noteSuppressedError("project-verify-static-checks.parseCheckSuccess", error, "probe");
    return false;
  }
}

function staticCheckArgs(paths: string[] | undefined): Record<string, unknown> {
  return paths && paths.length > 0 ? { paths } : {};
}

export interface ProjectVerifyCheck {
  check: string;
  success: boolean;
  skipped?: boolean;
  skipReason?: string;
  /** {@link LintCheckResult.unavailable} */
  unavailable?: boolean;
  /** {@link LintCheckResult.notApplicable} */
  notApplicable?: boolean;
  /** The deadline ended the check before it could judge: not checked. */
  cut?: string;
  output: string;
  /** The verdict end of a log-shaped `output` (`LintCheckResult.evidence`). */
  evidence?: string;
  durationMs?: number;
  /** Failed the same way before this session's changes: reported, not the verdict. */
  preexisting?: boolean;
}

function noWebSmokeTargetCheck(): ProjectVerifyCheck {
  return {
    check: PROJECT_VERIFY_TOOL_NAMES.web_smoke,
    success: true,
    skipped: true,
    skipReason: "no HTML entry in the project",
    notApplicable: true,
    output: "No HTML entry in the project — nothing to serve."
  };
}

export async function runRequestedStaticChecks(
  workspaceRoot: string,
  checks: readonly ProjectVerifyCheckId[],
  paths: string[] | undefined,
  sessionDelta: QualitySessionDelta | undefined
): Promise<ProjectVerifyCheck[]> {
  const args = staticCheckArgs(paths);
  const results: ProjectVerifyCheck[] = [];
  const webSmokeOwnsIntegration = checks.includes("web_smoke");
  for (const check of checks) {
    // workspace_web_smoke already delegates to the canonical integration
    // handler. Do not run that same scan a second time for profile=full.
    if (check === "integration" && webSmokeOwnsIntegration) continue;
    reportToolProgress({
      activity: phrase("progress.running_check", { check: check.replace(/_/g, " ") })
    });
    let raw: string;
    switch (check) {
      case "consistency":
        raw = await workspaceConsistencyCheck(workspaceRoot, args);
        break;
      case "contract":
        raw = await workspaceContractCheck(workspaceRoot, args);
        break;
      case "quality":
        raw = await workspaceQualityScan({
          workspaceRoot,
          ...(paths && paths.length > 0 ? { paths } : {}),
          maxFiles: 80,
          ...(sessionDelta ? { sessionDelta } : {})
        });
        break;
      case "perf":
        raw = await workspacePerfScan({
          workspaceRoot,
          ...(paths && paths.length > 0 ? { paths } : {}),
          maxFiles: 60
        });
        break;
      case "integration":
        raw = await workspaceIntegrationCheck(workspaceRoot, {
          ...args,
          max_files: 80
        });
        break;
      case "asset_integration":
        raw = await workspaceAssetIntegrationCheck(workspaceRoot, {
          ...args,
          max_files: 120
        });
        break;
      case "web_smoke":
        if (!(await hasWebSmokeTarget(workspaceRoot, paths))) {
          results.push(noWebSmokeTargetCheck());
          continue;
        }
        raw = await workspaceWebSmoke({
          workspaceRoot,
          ...(paths && paths.length > 0 ? { paths } : {})
        });
        break;
      case "package_security":
        raw = workspacePackageSecurityCheck(workspaceRoot);
        break;
      case "environment":
        raw = await workspaceEnvironmentCheck(workspaceRoot);
        break;
    }
    results.push({
      check: PROJECT_VERIFY_TOOL_NAMES[check],
      success: parseCheckSuccess(raw),
      output: raw.slice(0, 1_800)
    });
  }
  return results;
}
