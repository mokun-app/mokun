/**
 * The Python lint check: ruff over the written files or the project.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  SPAWN_TIMEOUT_MS,
  checkDeadline,
  runCommand,
  timedCheck,
  truncateOutput,
  unavailableCheck,
  type LintCheckResult
} from "./check-common.js";

/** Whether the project set ruff up; without that a missing ruff leaves nothing of its own unchecked. */
function configuresRuff(workspaceRoot: string): boolean {
  if (["ruff.toml", ".ruff.toml"].some((name) => existsSync(path.join(workspaceRoot, name)))) {
    return true;
  }
  const pyproject = path.join(workspaceRoot, "pyproject.toml");
  return existsSync(pyproject) && /^\s*\[tool\.ruff\b/m.test(readFileSync(pyproject, "utf8"));
}

export async function runPythonLint(
  workspaceRoot: string,
  paths?: string[]
): Promise<LintCheckResult> {
  return timedCheck("python-lint", async () => {
    const targets = paths?.filter((p) => /\.py$/i.test(p)) ?? [];
    if (targets.length === 0 && !existsSync(path.join(workspaceRoot, "pyproject.toml"))) {
      return {
        check: "python-lint",
        success: true,
        skipped: true,
        skipReason: "no python targets",
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }
    const ruffOutcome = await runCommand(
      "ruff",
      ["check", ...(targets.length ? targets : ["."])],
      workspaceRoot,
      checkDeadline("ruff", SPAWN_TIMEOUT_MS)
    );
    const ruff = ruffOutcome.result;
    if (ruff) {
      const output = truncateOutput(`${ruff.stdout}\n${ruff.stderr}`.trim());
      return {
        check: "python-lint",
        success: ruff.code === 0,
        output: output || "(no output)",
        durationMs: 0
      };
    }
    return {
      ...unavailableCheck("python-lint", "ruff", ruffOutcome),
      ...(ruffOutcome.timedOut || configuresRuff(workspaceRoot) ? {} : { notApplicable: true })
    };
  });
}
