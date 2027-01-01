/**
 * What a test runner printed, as data: how many tests passed and failed, and
 * for each failed one its name, the reason and the place in the code. Read from
 * the runners' own report formats (summary line, failure headings, stack
 * frames), never from words in a test's name or message.
 */

import { fileURLToPath } from "node:url";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { truncate } from "../../utils/text-utils.js";
import { extractTestFailureCatalog, isTestCommand } from "./shell-result-interpretation.js";

export interface TestFailure {
  name: string;
  reason?: string;
  file?: string;
  line?: number;
}

export interface TestReport {
  failed: number;
  /** Test files the runner could not load, so none of their tests ran. */
  broken?: number;
  /** Failed and passed tests; absent when the runner prints no total. */
  total?: number;
  /** Tests the runner left out; absent when it names none. */
  skipped?: number;
  failures: TestFailure[];
}

interface Counts {
  passed: number;
  failed: number;
  skipped: number;
}

/** Failed tests named in a report; the count says how many there are. @provenance cap */
const MAX_FAILURES = 12;
const MAX_NAME_CHARS = 160; // @provenance cap
const MAX_REASON_CHARS = 240; // @provenance cap

const count = (text: string, re: RegExp): number => Number(re.exec(text)?.[1] ?? 0);
const PASSED_RE = /(\d+) passed/;
const FAILED_RE = /(\d+) failed/;
const SKIPPED_RE = /(\d+) (?:skipped|ignored)/;

const words = (line: string): Counts => ({
  passed: count(line, PASSED_RE),
  failed: count(line, FAILED_RE),
  skipped: count(line, SKIPPED_RE)
});

/** Summary lines that hold both counts, by runner. A run over several packages prints several. */
const SUMMARIES: ReadonlyArray<{ line: RegExp; read: (line: string) => Counts }> = [
  // vitest `Tests  2 failed | 1 passed (3)`, jest `Tests:  2 failed, 1 passed, 3 total`
  { line: /^\s*Tests:?\s+\d+ (?:failed|passed|skipped|todo)\b/, read: words },
  // pytest `=== 2 failed, 1 passed in 0.04s ===`
  { line: /^=*\s*\d+ (?:failed|passed)\b.* in [\d.]+s\b/, read: words },
  // cargo `test result: FAILED. 1 passed; 1 failed; …`, deno `FAILED | 1 passed | 1 failed (4ms)`
  { line: /^test result: |^(?:ok|FAILED) \| \d+ passed/, read: words },
  // XCTest `Executed 3 tests, with 2 failures (0 unexpected) in …`
  {
    line: /^\s*Executed \d+ tests?, with /,
    read: (line) => {
      const failed = count(line, /with (?:\d+ tests? skipped and )?(\d+) failures?/);
      const skipped = count(line, /(\d+) tests? skipped/);
      return { failed, skipped, passed: count(line, /Executed (\d+)/) - failed - skipped };
    }
  },
  // dotnet `Failed!  - Failed:     2, Passed:     1, …`
  {
    line: /^\s*(?:Failed|Passed)!\s+- Failed:/,
    read: (line) => ({
      failed: count(line, /Failed:\s+(\d+)/),
      passed: count(line, /Passed:\s+(\d+)/),
      skipped: count(line, /Skipped:\s+(\d+)/)
    })
  }
];

/** Runners that print one count per line, as the last lines of the run. */
const COUNT_LINES: ReadonlyArray<Record<keyof Counts, RegExp>> = [
  {
    passed: /^(?:ℹ|#) pass (\d+)$/,
    failed: /^(?:ℹ|#) fail (\d+)$/,
    skipped: /^(?:ℹ|#) skipped (\d+)$/
  }, // node --test
  { passed: /^\s*(\d+) passing\b/, failed: /^\s*(\d+) failing$/, skipped: /^\s*(\d+) pending$/ }, // mocha
  { passed: /^\s*(\d+) pass$/, failed: /^\s*(\d+) fail$/, skipped: /^\s*(\d+) skip$/ } // bun
];

function sum(counts: readonly Counts[]): Counts | undefined {
  if (counts.length === 0) return undefined;
  return counts.reduce((all, next) => ({
    passed: all.passed + next.passed,
    failed: all.failed + next.failed,
    skipped: all.skipped + next.skipped
  }));
}

function readCounts(lines: readonly string[]): Counts | undefined {
  for (const { line: re, read } of SUMMARIES) {
    // XCTest repeats its total for every suite around the tests; the last line holds them all.
    const found = lines.filter((line) => re.test(line)).map(read);
    const total = re.source.includes("Executed") ? found.at(-1) : sum(found);
    if (total) return total;
  }
  for (const { passed, failed, skipped } of COUNT_LINES) {
    const numbers = (re: RegExp) =>
      lines.flatMap((line) => {
        const value = re.exec(line)?.[1];
        return value === undefined ? [] : [Number(value)];
      });
    const [good, bad] = [numbers(passed), numbers(failed)];
    if (good.length + bad.length === 0) continue;
    const add = (values: number[]) => values.reduce((all, value) => all + value, 0);
    return { passed: add(good), failed: add(bad), skipped: add(numbers(skipped)) };
  }
  return undefined;
}

/**
 * How a runner counts the files it could not load. vitest and jest count files that hold a
 * failed test the same way, so without a line of their own those files are broken only when
 * no test failed.
 */
const BROKEN_FILES: ReadonlyArray<{ line: RegExp; alsoFailedTests?: true }> = [
  { line: /^\s*⎯+ Failed Suites (\d+) ⎯+$/ }, // vitest
  { line: /^\s*(?:Test Files|Test Suites:)\s+(\d+) failed\b/, alsoFailedTests: true }, // vitest, jest
  { line: /^=*\s*(?:.*, )?(\d+) errors? in [\d.]+s\b/ } // pytest
];

/** Test binaries that did not build, named one per line: go, cargo. */
const UNBUILT_RE =
  /^(?:FAIL\t\S+ \[(?:build|setup) failed\]$|error: could not compile `[^`]+` \((?:(?:lib|bin "[^"]+") test|test "[^"]+")\))/;

/** A pytest test whose fixture raised: it counts as an error in the summary, and it is a failed test. */
const FIXTURE_ERROR_RE = /^_+ ERROR at (?:setup|teardown) of .+ _+$/;

function readBroken(lines: readonly string[], failedTests: number): number {
  for (const { line: re, alsoFailedTests } of BROKEN_FILES) {
    if (alsoFailedTests && failedTests > 0) continue;
    const found = lines.reduce((all, line) => all + count(line, re), 0);
    if (found > 0) return found;
  }
  return lines.filter((line) => UNBUILT_RE.test(line)).length;
}

/** The headings of failed tests, one format per runner; the text up to the next one belongs to it. */
const HEADINGS: readonly RegExp[] = [
  /^\s*FAIL\s+(\S+ > .+|\S+(?= \[ \S+ \]$))/, // vitest, a test or a whole file
  /^\s*●\s+(.+ › .+|[^›]+)$/, // jest
  /^\s*✖\s+(.+?)(?:\s+\([\d.]+m?s\))?$/, // node, spec
  /^\s*not ok \d+ - (.+)$/, // node, tap
  /^_{3,} (?:ERROR (?:collecting|at setup of|at teardown of) )?(.+?) _{3,}$/, // pytest
  /^---- (.+) stdout ----$/, // cargo
  /^\s*--- FAIL: (\S+)/, // go
  /^\s+\d+\) (.+)$/ // mocha
];

/** `src/tint.ts:12:4`, `file:///…/tint.ts:12`, `src/lib.rs:2:14`; dependencies and runner internals are no place to look. */
const PLACE_RE =
  /(file:\/\/\/[^\s()'"]+?|(?:[A-Za-z]:[\\/]|[\w.@/\\-])[^\s():'"]*\.\w+):(\d+)(?::\d+)?/;
const FRAME_RE = /^\s*(?:at |❯ |File "|\d+\||\||>)|^\s*(?:-{3,}|={3,}|⎯+|\.{3}$)/;

function placeIn(line: string): Pick<TestFailure, "file" | "line"> | undefined {
  const [, raw, number] = PLACE_RE.exec(line) ?? [];
  if (!raw || /[\\/]node_modules[\\/]/.test(raw)) return undefined;
  return { file: raw.startsWith("file:") ? localPath(raw) : raw, line: Number(number) };
}

function localPath(url: string): string {
  try {
    return fileURLToPath(url);
  } catch (error) {
    noteSuppressedError("test-report.localPath", error, "probe");
    return url;
  }
}

/** The assertion message of a failure block: pytest marks it, tap names it, every other runner prints it first. */
function reasonIn(block: readonly string[]): string | undefined {
  const marked = block.map((line) => /^E\s+(\S.*)$/.exec(line)?.[1]).find(Boolean);
  if (marked) return marked;
  const tap = block.findIndex((line) => /^\s*error: /.test(line));
  if (tap >= 0) {
    const inline = block[tap]!.replace(/^\s*error: /, "");
    return /^[|>]-?$/.test(inline) ? block[tap + 1]?.trim() : inline.replace(/^'(.*)'$/, "$1");
  }
  const said = block.map((line) => line.trim()).filter((line) => line && !FRAME_RE.test(line));
  // Rust and Go lead with the place, and the message follows on the line after it or behind it.
  const first = said[0];
  if (first === undefined) return undefined;
  const place = PLACE_RE.exec(first);
  if (!place) return first;
  const behind = first.slice(place.index + place[0].length).replace(/^:\s*/, "");
  return behind || said[1];
}

function failuresUnder(lines: readonly string[], heading: RegExp): TestFailure[] {
  const byName = new Map<string, TestFailure>();
  const starts = lines.flatMap((line, index) => (heading.test(line) ? [index] : []));
  starts.forEach((start, position) => {
    const name = heading.exec(lines[start]!)![1]!.trim();
    if (name.endsWith(":")) return;
    const block = lines.slice(start + 1, starts[position + 1] ?? lines.length);
    const end = block.findIndex((line) => SUMMARIES.some((summary) => summary.line.test(line)));
    const body = end >= 0 ? block.slice(0, end) : block;
    // tap reports the suite around a failed test as failed too; the test itself is listed.
    if (body.some((line) => /^\s*failureType: 'subtestsFailed'/.test(line))) return;
    const reason = reasonIn(body);
    const place = body.map(placeIn).find(Boolean);
    // A runner names a failed test in its progress list first and explains it further down.
    if (byName.get(name)?.file && !place) return;
    byName.set(name, {
      name: truncate(name, MAX_NAME_CHARS, "…"),
      ...(reason ? { reason: truncate(reason, MAX_REASON_CHARS, "…") } : {}),
      ...place
    });
  });
  const found = [...byName.values()];
  const explained = found.filter((failure) => failure.file);
  return explained.length > 0 ? explained : found;
}

function readFailures(output: string): TestFailure[] {
  const lines = output.split("\n");
  for (const heading of HEADINGS) {
    const failures = failuresUnder(lines, heading);
    if (failures.some((failure) => failure.file)) return failures;
  }
  return extractTestFailureCatalog(output, MAX_FAILURES).map((name) => ({ name }));
}

/** The report in a test command's output; undefined when the command runs no tests or the runner reported none. */
export function readTestReport(command: string, output: string): TestReport | undefined {
  if (!command || !isTestCommand(command)) return undefined;
  const text = output.replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const fixtureErrors = lines.filter((line) => FIXTURE_ERROR_RE.test(line)).length;
  const read = readCounts(lines);
  const counts = fixtureErrors
    ? {
        passed: read?.passed ?? 0,
        failed: (read?.failed ?? 0) + fixtureErrors,
        skipped: read?.skipped ?? 0
      }
    : read;
  const broken = readBroken(lines, counts?.failed ?? 0) - fixtureErrors;
  if (broken > 0) {
    return {
      failed: counts?.failed ?? 0,
      broken,
      ...(counts ? { total: counts.failed + counts.passed } : {}),
      failures: readFailures(text).slice(0, MAX_FAILURES)
    };
  }
  if (counts && counts.failed + counts.passed === 0) return undefined;
  if (counts?.failed === 0) {
    const skipped = counts.skipped > 0 ? { skipped: counts.skipped } : {};
    return { failed: 0, total: counts.passed, ...skipped, failures: [] };
  }
  const failures = readFailures(text);
  const failed = counts?.failed ?? failures.filter((failure) => failure.file).length;
  if (failed === 0) return undefined;
  return {
    failed,
    ...(counts ? { total: counts.failed + counts.passed } : {}),
    failures: failures.slice(0, MAX_FAILURES)
  };
}
