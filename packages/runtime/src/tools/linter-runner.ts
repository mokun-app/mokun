import { runPackageAudit } from "./checks/audit.js";
import type { LintCheckResult } from "./checks/check-common.js";
import { runEslint } from "./checks/eslint.js";
import { runNodeSyntaxCheck } from "./checks/node-syntax.js";
import { runPythonLint } from "./checks/python.js";
import { runProjectTests } from "./checks/tests.js";
import { runTypecheck } from "./checks/typescript.js";

export interface RunProjectChecksOptions {
  workspaceRoot: string;
  paths?: string[];
  /** Files the caller asked to verify: the test step narrows to their related tests. */
  testPaths?: string[];
  includeTests?: boolean;
  includeAudit?: boolean;
}

export async function runProjectChecks(
  options: RunProjectChecksOptions
): Promise<LintCheckResult[]> {
  const { workspaceRoot, paths, testPaths, includeTests = true, includeAudit = true } = options;
  const checks: LintCheckResult[] = [];
  checks.push(await runTypecheck(workspaceRoot, paths));
  checks.push(await runEslint(workspaceRoot, paths));
  checks.push(await runPythonLint(workspaceRoot, paths));
  // Syntax check is applicable for static JS projects that have no TypeScript/ESLint tooling.
  if (paths?.some((p) => /\.m?js$/i.test(p))) {
    checks.push(await runNodeSyntaxCheck(workspaceRoot, paths));
  }
  if (includeAudit) checks.push(await runPackageAudit(workspaceRoot));
  if (includeTests) checks.push(await runProjectTests(workspaceRoot, testPaths));
  return checks;
}
