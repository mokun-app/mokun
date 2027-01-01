import { describe, expect, it } from "vitest";

import {
  NODE_REPORT,
  VITEST_UNLOADED_REPORT
} from "../../tools/shell/test-support/test-report-outputs.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { deriveStepDetail } from "./display-detail.js";

const args = { command: "npm test", description: "Check the colours" };
const failedRun = `Error: command exited with code 1\n${NODE_REPORT}`;

const present = (rawOutput: string, phase: "completed" | "failed") =>
  buildToolPresentation({
    toolName: "shell_exec",
    args,
    phase,
    isError: phase === "failed",
    rawOutput
  });

describe("a shell step that ran tests", () => {
  it("counts the tests in its title and asks for a look instead of having failed", () => {
    const step = present(failedRun, "failed");
    expect(step).toMatchObject({
      phase: "completed",
      tone: "warning",
      title: "2 of 3 tests failed",
      subtitle: "npm test",
      program: "npm"
    });
    expect(step.outcome).toBeUndefined();
  });

  it("reads a green run by its count, without a tone", () => {
    const step = present("ℹ tests 2\nℹ pass 2\nℹ fail 0\n", "completed");
    expect(step.title).toBe("2 of 2 tests passed");
    expect(step.tone).toBeUndefined();
    const some = present("ℹ pass 2\nℹ fail 0\nℹ skipped 1\n", "completed");
    expect(some.title).toBe("2 tests passed, 1 skipped");
  });

  it("stays a failed command when it broke before any test ran", () => {
    const output = 'Error: command exited with code 1\nnpm error Missing script: "test"';
    const step = present(output, "failed");
    expect(step.phase).toBe("failed");
    expect(step.tone).toBeUndefined();
    expect(
      deriveStepDetail({ toolName: "shell_exec", output, args, failed: true })?.failure
    ).toContain("Missing script");
  });

  it("shows a test file that could not load as the run's result", () => {
    const output = `Error: command exited with code 1\n${VITEST_UNLOADED_REPORT}`;
    const call = { command: "npx vitest run test/tint.test.ts" };
    expect(
      buildToolPresentation({
        toolName: "shell_exec",
        args: call,
        phase: "failed",
        isError: true,
        rawOutput: output
      })
    ).toMatchObject({ phase: "completed", tone: "warning", title: "1 test file could not run" });
    expect(
      deriveStepDetail({ toolName: "shell_exec", output, args: call, failed: true })?.checks
    ).toEqual([expect.objectContaining({ label: "test/tint.test.ts", passed: false })]);
  });

  it("lists the failed tests and keeps the whole output behind a control", () => {
    const detail = deriveStepDetail({
      toolName: "shell_exec",
      output: failedRun,
      args,
      failed: true
    });
    expect(detail?.failure).toBeUndefined();
    expect(detail?.checks).toEqual([
      expect.objectContaining({
        label: "mixes two colours",
        passed: false,
        place: "/work/tint/test/tint.test.js:2"
      }),
      expect.objectContaining({ label: "reads a legend", place: "/work/tint/test/tint.test.js:3" })
    ]);
    expect(detail?.output).toMatchObject({
      rawLabel: "Show output",
      exitCode: 1,
      command: "npm test"
    });
    expect(detail?.output?.preview.startsWith("▶ tint")).toBe(true);
  });

  it("names files from the folder the command ran in", () => {
    const output =
      "Error: command exited with code 1\n--- FAIL: TestMix (0.00s)\n    tint_test.go:3: got 1, want 2\nFAIL\n";
    const detail = deriveStepDetail({
      toolName: "shell_exec",
      output,
      args: { command: "go test ./...", working_directory: "tools/tint" },
      failed: true
    });
    expect(detail?.checks).toEqual([
      {
        label: "TestMix",
        passed: false,
        note: "got 1, want 2",
        place: "tools/tint/tint_test.go:3"
      }
    ]);
  });
});
