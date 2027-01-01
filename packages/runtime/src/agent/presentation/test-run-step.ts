/**
 * A shell step that ran tests, as its report: the row's title counts the tests,
 * the body lists the failed ones. A run with failed tests did its job, so its
 * step is completed and asks for attention (`tone`) instead of reading as a
 * command that broke.
 */

import { isAbsolute, join } from "node:path";

import { readTestReport, type TestReport } from "../../tools/shell/test-report.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepDetail, StepDetailCheck } from "../../contracts/step-detail-types.js";
import { outputBlock } from "./display-detail-output.js";
import { readStepResult, type StepDetailInput, type StepResult } from "./display-step-result.js";

const EXIT_LINE_RE = /^Error: command exited with code (\d+)\n/;

type RunInput = Pick<StepDetailInput, "toolName" | "args">;

/** The report of the tests a finished `shell_exec` ran; undefined for any other step. */
export function testRunReport(input: RunInput, result: StepResult): TestReport | undefined {
  if (input.toolName !== "shell_exec" || result.record) return undefined;
  const command = input.args?.command;
  return typeof command === "string" ? readTestReport(command, result.body) : undefined;
}

/** `testRunReport` of a result text that nobody has read yet. */
export function testRunOf(input: RunInput, output: string | undefined): TestReport | undefined {
  if (input.toolName !== "shell_exec" || output === undefined) return undefined;
  const result = readStepResult(output);
  return result ? testRunReport(input, result) : undefined;
}

/** Whether the run has something to look at: a failed test or a file that did not load. */
export function testRunNeedsLook({ failed, broken }: TestReport): boolean {
  return failed > 0 || broken !== undefined;
}

export function testRunTitle({ failed, broken, total, skipped }: TestReport): DisplayPhrase {
  if (failed === 0 && broken) return phrase("outcome.test_files_broken", { count: broken });
  if (total === undefined) return phrase("outcome.tests_failed", { count: failed });
  if (failed === 0 && skipped) {
    return phrase("outcome.tests_passed_skipped", { count: total, skipped });
  }
  return failed > 0
    ? phrase("outcome.tests_failed_of", { count: failed, total })
    : phrase("outcome.tests_passed_of", { count: total, total });
}

/** The failed tests, with the whole output behind its own control. */
export function testRunDetail(
  report: TestReport,
  body: string,
  args: Record<string, unknown> | undefined,
  previewChars: number
): StepDetail {
  const folder = [args?.working_directory, args?.cwd].find((dir) => typeof dir === "string");
  const checks = report.failures.map(({ name, reason, file, line }): StepDetailCheck => {
    const path = file && folder && !isAbsolute(file) ? join(folder, file) : file;
    return {
      label: name,
      passed: false,
      ...(reason ? { note: reason } : {}),
      ...(path ? { place: `${path}:${line}` } : {})
    };
  });
  const exitCode = EXIT_LINE_RE.exec(body)?.[1];
  const command = typeof args?.command === "string" ? args.command.trim() : undefined;
  const output = outputBlock(body.replace(EXIT_LINE_RE, ""), previewChars, {
    ...(command ? { command } : {}),
    ...(exitCode !== undefined ? { exitCode: Number(exitCode) } : {})
  });
  const rawLabelPhrase = phrase("detail.show_output");
  return {
    ...(checks.length > 0 ? { checks } : {}),
    ...(output
      ? { output: { ...output, rawLabel: renderBasePhrase(rawLabelPhrase), rawLabelPhrase } }
      : {})
  };
}
