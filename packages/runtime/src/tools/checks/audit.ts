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
    const pm = detectPackageManager(workspaceRoot);
    const cmd = pm;
    const args =
      pm === "npm" ? ["audit", "--audit-level=high", "--json"] : ["audit", "--audit-level", "high"];
    const outcome = await runCommand(
      cmd,
      args,
      workspaceRoot,
      checkDeadline("audit", SPAWN_TIMEOUT_MS, AUDIT_CEILING_MS)
    );
    const result = outcome.result;
    if (!result) return unavailableCheck("audit", "audit", outcome);
    let highVulns = 0;
    if (pm === "npm" && result.stdout.trim()) {
      try {
        const parsed = JSON.parse(result.stdout) as {
          metadata?: { vulnerabilities?: { high?: number; critical?: number } };
        };
        highVulns =
          (parsed.metadata?.vulnerabilities?.high ?? 0) +
          (parsed.metadata?.vulnerabilities?.critical ?? 0);
      } catch {
        highVulns = result.code !== 0 ? 1 : 0;
      }
    } else {
      highVulns = result.code !== 0 ? 1 : 0;
    }
    const output = truncateOutput(`${result.stdout}\n${result.stderr}`.trim());
    return {
      check: "audit",
      success: highVulns === 0,
      output: output || (highVulns > 0 ? "High/critical vulnerabilities reported." : "(clean)"),
      durationMs: 0
    };
  });
}
