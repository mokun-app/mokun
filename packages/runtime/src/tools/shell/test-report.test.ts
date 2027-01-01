import { describe, expect, it } from "vitest";

import { readTestReport } from "./test-report.js";
import {
  CARGO_REPORT,
  GO_REPORT,
  NODE_REPORT,
  PYTEST_FIXTURE_REPORT,
  PYTEST_REPORT,
  PYTEST_UNLOADED_REPORT,
  TAP_REPORT,
  VITEST_REPORT,
  VITEST_UNLOADED_REPORT
} from "./test-support/test-report-outputs.js";

describe("readTestReport", () => {
  it("reads node's own runner in both of its formats", () => {
    const failures = [
      {
        name: "mixes two colours",
        reason: expect.stringContaining("Expected values to be strictly equal"),
        file: "/work/tint/test/tint.test.js",
        line: 2
      },
      {
        name: "reads a legend",
        reason: expect.stringContaining("no legend"),
        file: "/work/tint/test/tint.test.js",
        line: 3
      }
    ];
    expect(readTestReport("node --test", NODE_REPORT)).toEqual({ failed: 2, total: 3, failures });
    expect(readTestReport("npm test", TAP_REPORT)).toMatchObject({ failed: 2, total: 3, failures });
  });

  it("reads vitest", () => {
    expect(readTestReport("npx vitest run", VITEST_REPORT)).toEqual({
      failed: 2,
      total: 3,
      failures: [
        {
          name: "test/tint.test.ts > tint > mixes two colours",
          reason: "AssertionError: expected '#112233' to be '#112234' // Object.is equality",
          file: "test/tint.test.ts",
          line: 2
        },
        {
          name: "test/tint.test.ts > reads a legend",
          reason: "Error: no legend",
          file: "test/tint.test.ts",
          line: 3
        }
      ]
    });
  });

  it("reads pytest", () => {
    expect(readTestReport("python3 -m pytest", PYTEST_REPORT)).toEqual({
      failed: 2,
      total: 3,
      failures: [
        {
          name: "test_mix",
          reason: "AssertionError: assert '#112233' == '#112234'",
          file: "test_tint.py",
          line: 2
        },
        { name: "test_legend", reason: "ValueError: no legend", file: "test_tint.py", line: 6 }
      ]
    });
  });

  it("reads cargo and go, which prints no total", () => {
    expect(readTestReport("cargo test", CARGO_REPORT)).toEqual({
      failed: 1,
      total: 2,
      failures: [
        { name: "mixes", reason: "assertion `left == right` failed", file: "src/lib.rs", line: 2 }
      ]
    });
    expect(readTestReport("go test ./...", GO_REPORT)).toEqual({
      failed: 1,
      failures: [{ name: "TestMix", reason: "got 1, want 2", file: "tint_test.go", line: 3 }]
    });
  });

  it("reads jest", () => {
    const output = [
      "FAIL test/tint.test.js",
      "  ● tint › mixes two colours",
      "",
      "    expect(received).toBe(expected) // Object.is equality",
      "",
      "    > 3 | expect(mix()).toBe(2);",
      "",
      "      at Object.toBe (test/tint.test.js:3:19)",
      "",
      "Test Suites: 1 failed, 1 total",
      "Tests:       1 failed, 4 passed, 5 total"
    ].join("\n");
    expect(readTestReport("npx jest", output)).toEqual({
      failed: 1,
      total: 5,
      failures: [
        {
          name: "tint › mixes two colours",
          reason: "expect(received).toBe(expected) // Object.is equality",
          file: "test/tint.test.js",
          line: 3
        }
      ]
    });
  });

  it("adds up the packages of one run", () => {
    const output = "      Tests  4 passed (4)\n      Tests  1 failed | 2 passed (3)\n";
    expect(readTestReport("npm test", output)).toMatchObject({ failed: 1, total: 7 });
  });

  it("reports a green run by its count alone", () => {
    expect(readTestReport("npm test", "ℹ tests 2\nℹ pass 2\nℹ fail 0\n")).toEqual({
      failed: 0,
      total: 2,
      failures: []
    });
  });

  it("reports a test file the runner could not load", () => {
    expect(readTestReport("npx vitest run", VITEST_UNLOADED_REPORT)).toEqual({
      failed: 0,
      broken: 1,
      failures: [
        {
          name: "test/tint.test.ts",
          reason:
            "Error: Cannot find module '../src/tint' imported from /work/tint/test/tint.test.ts",
          file: "test/tint.test.ts",
          line: 1
        }
      ]
    });
    expect(readTestReport("pytest", PYTEST_UNLOADED_REPORT)).toEqual({
      failed: 0,
      broken: 1,
      failures: [
        {
          name: "test_tint.py",
          reason: "ModuleNotFoundError: No module named 'tint'",
          file: "test_tint.py",
          line: 1
        }
      ]
    });
  });

  it("knows a file that did not load from the last lines alone", () => {
    const tail = VITEST_UNLOADED_REPORT.split("\n").slice(-6).join("\n");
    expect(readTestReport("npx vitest run | tail -6", tail)).toMatchObject({
      failed: 0,
      broken: 1
    });
    expect(
      readTestReport("npx jest", "Test Suites: 1 failed, 1 total\nTests:       0 total\n")
    ).toMatchObject({ failed: 0, broken: 1 });
  });

  it("reads a test build that failed in go and cargo", () => {
    const go =
      "# tint [tint.test]\n./tint_test.go:6:5: undefined: Mix\nFAIL\ttint [build failed]\nFAIL\n";
    expect(readTestReport("go test ./...", go)).toMatchObject({ failed: 0, broken: 1 });
    const cargo =
      "error[E0425]: cannot find function `mix` in module `super`\nerror: could not compile `tint` (lib test) due to 1 previous error\n";
    expect(readTestReport("cargo test", cargo)).toMatchObject({ failed: 0, broken: 1 });
    const library = "error: could not compile `tint` (lib) due to 1 previous error\n";
    expect(readTestReport("cargo test", library)).toBeUndefined();
  });

  it("never calls a run green in which a file did not load", () => {
    const vitest = " Test Files  1 failed | 1 passed (2)\n      Tests  5 passed (5)\n";
    expect(readTestReport("npx vitest run", vitest)).toMatchObject({
      failed: 0,
      broken: 1,
      total: 5
    });
    const pytest =
      "========================== 1 passed, 1 error in 0.04s ==========================\n";
    expect(readTestReport("pytest", pytest)).toMatchObject({ failed: 0, broken: 1, total: 1 });
  });

  it("counts a test whose fixture raised as failed", () => {
    expect(readTestReport("pytest", PYTEST_FIXTURE_REPORT)).toEqual({
      failed: 1,
      total: 2,
      failures: [
        { name: "test_mix", reason: "RuntimeError: no palette", file: "test_tint.py", line: 5 }
      ]
    });
  });

  it("says how many tests the runner left out", () => {
    const reports: ReadonlyArray<[command: string, output: string]> = [
      ["pytest", "================ 7 passed, 2 skipped in 0.31s ================"],
      ["npx vitest run", "      Tests  7 passed | 2 skipped (9)"],
      ["npx jest", "Tests:       2 skipped, 7 passed, 9 total"],
      ["cargo test", "test result: ok. 7 passed; 0 failed; 2 ignored; 0 measured; 0 filtered out"],
      [
        "swift test",
        "\t Executed 9 tests, with 2 tests skipped and 0 failures (0 unexpected) in 0.1"
      ],
      ["dotnet test", "Passed!  - Failed:     0, Passed:     7, Skipped:     2, Total:     9"],
      ["node --test", "ℹ tests 9\nℹ pass 7\nℹ fail 0\nℹ cancelled 0\nℹ skipped 2"],
      ["npx mocha", "  7 passing (4ms)\n  2 pending"],
      ["bun test", " 7 pass\n 2 skip\n 0 fail"]
    ];
    for (const [command, output] of reports) {
      expect(readTestReport(command, output), command).toEqual({
        failed: 0,
        total: 7,
        skipped: 2,
        failures: []
      });
    }
  });

  it("is no report when nothing ran or the command is no test", () => {
    expect(readTestReport("npm test", 'npm error Missing script: "test"')).toBeUndefined();
    expect(readTestReport("npm test", "SyntaxError: Unexpected token")).toBeUndefined();
    expect(readTestReport("cat report.txt", VITEST_REPORT)).toBeUndefined();
  });
});
