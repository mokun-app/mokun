import { describe, expect, it } from "vitest";

import { readTestReport } from "./test-report.js";
import {
  CARGO_REPORT,
  GO_REPORT,
  NODE_REPORT,
  PYTEST_REPORT,
  TAP_REPORT,
  VITEST_REPORT
} from "./test-report.fixtures.js";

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

  it("is no report when nothing ran or the command is no test", () => {
    expect(readTestReport("npm test", 'npm error Missing script: "test"')).toBeUndefined();
    expect(readTestReport("npm test", "SyntaxError: Unexpected token")).toBeUndefined();
    expect(readTestReport("cat report.txt", VITEST_REPORT)).toBeUndefined();
  });
});
