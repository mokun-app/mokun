/**
 * The JavaScript syntax check: `node --check` per written file.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { declaresPackageDependencies, readPackageJsonShape } from "../project-tooling-probe.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import {
  QUICK_CHECK_CEILING_MS,
  QUICK_LINT_TIMEOUT_MS,
  checkDeadline,
  runCommand,
  timedCheck,
  truncateOutput,
  type LintCheckResult
} from "./check-common.js";

/**
 * The changed JavaScript files nothing transforms before it runs: their own package declares no
 * dependency. A bundler's source may hold syntax `node` alone does not read.
 */
export function untransformedScripts(workspaceRoot: string, changed: readonly string[]): string[] {
  const root = path.resolve(workspaceRoot);
  return changed.filter((rel) => {
    const abs = path.resolve(root, rel);
    if (!/\.m?js$/i.test(rel) || !abs.startsWith(root + path.sep) || !existsSync(abs)) return false;
    let dir = path.dirname(abs);
    while (dir !== root && !existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
    return !declaresPackageDependencies(readPackageJsonShape(dir));
  });
}

export async function runNodeSyntaxCheck(
  workspaceRoot: string,
  paths?: string[]
): Promise<LintCheckResult> {
  return timedCheck("node-syntax", async () => {
    const jsFiles = paths?.filter((p) => /\.m?js$/i.test(p)) ?? [];
    if (jsFiles.length === 0) {
      return {
        check: "node-syntax",
        success: true,
        skipped: true,
        skipReason: "no javascript files",
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }

    const failures: string[] = [];
    const unavailable: string[] = [];
    for (const rel of jsFiles) {
      const classified = resolveWorkspaceToolPath(rel, workspaceRoot);
      if (classified.kind !== "inside" || !classified.relative || classified.relative === ".") {
        failures.push(`${rel}: path outside workspace`);
        continue;
      }
      const abs = path.resolve(workspaceRoot, classified.relative);
      const root = path.resolve(workspaceRoot);
      if (abs !== root && !abs.startsWith(root + path.sep)) {
        failures.push(`${rel}: path outside workspace`);
        continue;
      }
      if (!existsSync(abs)) {
        failures.push(`${classified.relative}: file not found`);
        continue;
      }
      const { result } = await runCommand(
        "node",
        ["--check", abs],
        workspaceRoot,
        checkDeadline("node-check", QUICK_LINT_TIMEOUT_MS, QUICK_CHECK_CEILING_MS)
      );
      if (!result) {
        unavailable.push(rel);
        continue;
      }
      if (result.code !== 0) {
        failures.push(
          `${rel}: ${truncateOutput(`${result.stdout}\n${result.stderr}`.trim() || "syntax error")}`
        );
      }
    }

    if (unavailable.length > 0 && failures.length === 0) {
      return {
        check: "node-syntax",
        success: true,
        skipped: true,
        skipReason: "node --check unavailable",
        output: `Skipped ${unavailable.length} file(s): node --check unavailable (${unavailable.join(", ")}). Browser/HTTP checks still apply.`,
        durationMs: 0
      };
    }

    return {
      check: "node-syntax",
      success: failures.length === 0,
      output:
        failures.length > 0
          ? failures.join("\n")
          : unavailable.length > 0
            ? `Checked with skips: ${unavailable.join(", ")} unavailable.`
            : `Checked ${jsFiles.length} file(s).`,
      durationMs: 0
    };
  });
}
