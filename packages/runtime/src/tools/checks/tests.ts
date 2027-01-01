/**
 * The project test run, narrowed to the tests the verified files can break.
 */

import {
  COMMAND_NOT_FOUND_EXIT,
  resolveProjectTestCommand,
  testRunDeadline,
  type ProjectTestResolution
} from "../project-test-resolve.js";
import {
  resolveAffectedTestCommand,
  testCommandRoot,
  type AffectedTestResolution
} from "../project-test-affected.js";
import { collectedNoTests } from "../project-test-python.js";
import { environmentBlockedReason } from "../test-environment.js";
import { truncateStart } from "../../utils/text-utils.js";
import {
  MAX_OUTPUT_CHARS,
  runCommand,
  timedCheck,
  unavailableCheck,
  verdictExcerpt,
  type LintCheckResult
} from "./check-common.js";

/** With `paths` (the files the caller named) only the tests those files can break run. */
export async function runProjectTests(
  workspaceRoot: string,
  paths?: readonly string[]
): Promise<LintCheckResult> {
  return timedCheck("test", async () => {
    const resolved: ProjectTestResolution | AffectedTestResolution =
      paths && paths.length > 0
        ? await resolveAffectedTestCommand(workspaceRoot, paths)
        : await resolveProjectTestCommand(workspaceRoot);
    if ("skipped" in resolved) {
      return {
        check: "test",
        success: true,
        skipped: true,
        skipReason: resolved.skipReason,
        // Any skip but "nothing to test" leaves the project's tests unrun.
        ...(resolved.notApplicable ? { notApplicable: true } : { unavailable: true }),
        output: "",
        durationMs: 0
      };
    }
    const outcome = await runCommand(
      resolved.command,
      resolved.args,
      testCommandRoot(workspaceRoot, resolved),
      testRunDeadline(resolved.label)
    );
    const result = outcome.result;
    if (!result) return unavailableCheck("test", resolved.label, outcome);
    if (result.code === COMMAND_NOT_FOUND_EXIT) {
      return {
        check: "test",
        success: true,
        skipped: true,
        skipReason: `${resolved.label}: the test command is not installed`,
        unavailable: true,
        output: "",
        durationMs: 0
      };
    }
    if (collectedNoTests(resolved.label, result.code)) {
      return {
        check: "test",
        success: true,
        skipped: true,
        skipReason: `${resolved.label}: no tests collected`,
        notApplicable: true,
        output: "",
        durationMs: 0
      };
    }
    const log = `${result.stdout}\n${result.stderr}`.trim();
    const blocked = result.code === 0 ? null : environmentBlockedReason(log);
    if (blocked) {
      return {
        check: "test",
        success: true,
        skipped: true,
        skipReason: `${resolved.label}: not checked — ${blocked}`,
        unavailable: true,
        output: "",
        durationMs: 0
      };
    }
    const scope =
      "scope" in resolved && typeof resolved.scope === "string"
        ? `${resolved.label} (${resolved.scope} tests)\n`
        : "";
    return {
      check: "test",
      success: result.code === 0,
      output: scope + (truncateStart(log, MAX_OUTPUT_CHARS) || "(no output)"),
      ...(result.code !== 0 ? { evidence: verdictExcerpt(log) } : {}),
      durationMs: 0
    };
  });
}
