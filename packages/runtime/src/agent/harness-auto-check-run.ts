// ── Harness auto checks ─────────────────────────────────────────────────────
// Runs one planned check and attributes a failure to this run or to the project.
import { sniffBehavioralVerifyRecipe } from "../tools/browser-verify/behavioral-verify-recipes.js";
import { workspaceBrowserVerify } from "../tools/workspace/workspace-browser-verify.js";
import { runRegressionLedger } from "./regression-ledger.js";
import type { HarnessAutoCheckName } from "./harness-check-plan.js";
import { sniffVerificationContext } from "./verification-router.js";
import { workspaceQualityScan } from "../tools/workspace/workspace-quality-scan.js";
import { type QualitySessionDelta } from "../tools/workspace/workspace-quality-god-file.js";
import type { VerifyBaselineRunner } from "../tools/project-verify-baseline.js";
import { workspaceConsistencyCheck } from "../tools/workspace/workspace-consistency-check.js";
import { workspaceContractCheck } from "./contracts/index.js";
import { workspaceIntegrationCheck } from "../tools/workspace/workspace-integration-check.js";
import { workspaceAssetIntegrationCheck } from "../tools/workspace/workspace-asset-integration-check.js";
import { checkStandaloneHtmlPolicy } from "./standalone-html-policy.js";
import { workspaceWebSmoke } from "../tools/workspace/workspace-web-smoke.js";
import path from "node:path";
import { workspacePackageSecurityCheck } from "../tools/workspace/workspace-package-security-check.js";
import { workspaceRunnablePreflight } from "../tools/runnable-preflight.js";
import { workspacePerfScan } from "../tools/workspace/workspace-perf-scan.js";
import { workspaceProjectVerify } from "../tools/project-verifier.js";
import { hasPackageManifestChanges } from "./qa-gate.js";
import { asScalarString } from "../utils/unknown-record.js";
import type { HarnessAutoVerifyOptions } from "./harness-auto-verify.js";
import { finalTierFailureAttributor } from "./turn/run/done-check-baseline.js";
import { buildCheckResult } from "./auto-verify-result.js";
import { preexistingFailureResult } from "./evidence/verification-evidence.js";

async function behavioralVerifyCheck(
  workspaceRoot: string,
  staticFiles: string[]
): Promise<string> {
  const recipe = await sniffBehavioralVerifyRecipe({
    workspaceRoot,
    changedFiles: staticFiles
  });
  if (!recipe) {
    return JSON.stringify({
      success: false,
      summary: "No HTML entry for behavioral verify recipe."
    });
  }
  return workspaceBrowserVerify({
    workspaceRoot,
    ...(recipe.htmlPath ? { htmlPath: recipe.htmlPath } : {}),
    noConsoleErrors: true,
    evaluate: recipe.evaluate,
    clicks: recipe.clicks,
    ...(recipe.postClickEvaluate ? { postClickEvaluate: recipe.postClickEvaluate } : {}),
    ...(recipe.waitAfterLoadMs !== undefined ? { waitAfterLoadMs: recipe.waitAfterLoadMs } : {}),
    // Console + recipe asserts only — no auto vision inject on harness verify.
    autoBehavioralRecipe: false
  });
}

async function regressionLedgerCheck(workspaceRoot: string): Promise<string> {
  const report = await runRegressionLedger(workspaceRoot);
  if (report.entries.length === 0) {
    return JSON.stringify({ success: true, summary: "No regression ledger entries." });
  }
  return JSON.stringify({
    success: report.allPassed,
    summary: report.allPassed
      ? `All ${report.results.length} regression check(s) passed.`
      : `Regression ledger: ${report.results.filter((r) => !r.success).length} failure(s).`,
    findings: report.results
      .filter((r) => !r.success)
      .map((r) => ({ severity: "error", message: `${r.label}: ${r.summary}` }))
  });
}

export async function executeCheck(
  check: HarnessAutoCheckName,
  workspaceRoot: string,
  changedFiles: string[],
  sniff: Awaited<ReturnType<typeof sniffVerificationContext>>,
  sessionDelta?: QualitySessionDelta,
  baseline?: VerifyBaselineRunner
): Promise<string> {
  const pathArgs = { paths: changedFiles, max_files: 80 };
  const staticFiles = changedFiles.filter((file) => !sniff.servedSources.includes(file));
  switch (check) {
    case "workspace_consistency_check":
      return workspaceConsistencyCheck(workspaceRoot, pathArgs);
    case "workspace_contract_check":
      return workspaceContractCheck(workspaceRoot, pathArgs);
    case "workspace_integration_check":
      return workspaceIntegrationCheck(workspaceRoot, pathArgs);
    case "workspace_asset_integration_check":
      return workspaceAssetIntegrationCheck(workspaceRoot, pathArgs);
    case "workspace_standalone_html_policy":
      return checkStandaloneHtmlPolicy({ workspaceRoot, changedFiles });
    case "workspace_web_smoke":
      return workspaceWebSmoke({
        workspaceRoot,
        paths: staticFiles,
        // Absolute changed files sit in a write grant (project library, working
        // folder) — this session wrote them through the write sandbox, so their
        // folders may serve the page.
        grantRoots: staticFiles
          .filter((file) => path.isAbsolute(file))
          .map((file) => path.dirname(file))
      });
    case "behavioral_verify":
      return behavioralVerifyCheck(workspaceRoot, staticFiles);
    case "workspace_package_security_check":
      return workspacePackageSecurityCheck(workspaceRoot);
    case "stack_runnable_preflight":
      return workspaceRunnablePreflight(workspaceRoot, false);
    case "workspace_quality_scan":
      return workspaceQualityScan({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {}),
        ...(sessionDelta ? { sessionDelta } : {})
      });
    case "workspace_perf_scan":
      return workspacePerfScan({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {})
      });
    case "workspace_verify_project":
      return workspaceProjectVerify({
        workspaceRoot,
        ...(changedFiles.length > 0 ? { paths: changedFiles } : {}),
        includeTests: true,
        includeAudit: hasPackageManifestChanges(changedFiles),
        includeQualityScan: false,
        ...(sessionDelta ? { sessionDelta } : {}),
        ...(baseline ? { baseline } : {})
      });
    case "regression_ledger":
      return regressionLedgerCheck(workspaceRoot);
    default:
      return JSON.stringify({
        success: false,
        summary: `Unknown auto-verify check: ${asScalarString(check)}`
      });
  }
}

export async function attributeFinalFailure(
  check: HarnessAutoCheckName,
  raw: string,
  options: HarnessAutoVerifyOptions,
  sniff: Awaited<ReturnType<typeof sniffVerificationContext>>
): Promise<string> {
  const attribute =
    options.attributeFailure ??
    (options.attributionHost
      ? finalTierFailureAttributor(
          options.attributionHost,
          options.changedFiles,
          options.baselineMemo
        )
      : undefined);
  if (!attribute) return raw;
  // `workspace_verify_project` attributes inside itself, per check.
  if (check !== "stack_runnable_preflight" || buildCheckResult(check, raw).success) return raw;
  const own = await attribute(check, raw, (root) =>
    executeCheck(check, root, options.changedFiles, sniff, options.sessionDelta)
  );
  if (own.length > 0) return raw;
  return preexistingFailureResult(
    `${check}: only failures that existed before this run (reported, not blocking).`
  );
}
