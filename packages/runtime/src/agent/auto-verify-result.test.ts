import { describe, expect, it } from "vitest";
import { buildCheckResult } from "./auto-verify-result.js";

const CHECK = "workspace_verify_project";

describe("buildCheckResult for a partial verdict", () => {
  it("lists every skipped part as not checked when nothing failed, whatever flag it carries", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: [],
        summary: "Project verification partial — only 1 check(s) ran; 2 skipped.",
        checks: [
          { check: "node-syntax", success: true },
          { check: "lint", success: true, skipped: true, skipReason: "no eslint config found" },
          {
            check: "test",
            success: false,
            skipped: true,
            unavailable: true,
            skipReason: "npm-test unavailable"
          }
        ]
      })
    );

    expect(result.success).toBe(false);
    expect(result.findings).toEqual([]);
    expect(result.notChecked).toEqual([
      { check: "lint", reason: "no eslint config found" },
      { check: "test", reason: "npm-test unavailable" }
    ]);
  });

  it("leaves out a part the project has nothing for, and keeps one that could not run", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: [],
        summary: "Project verification partial.",
        checks: [
          {
            check: "typecheck",
            success: true,
            skipped: true,
            skipReason: "no tsconfig.json",
            notApplicable: true
          },
          {
            check: "eslint",
            success: true,
            skipped: true,
            skipReason: "no eslint config",
            notApplicable: true
          },
          {
            check: "test",
            success: true,
            skipped: true,
            unavailable: true,
            skipReason: "npm-test unavailable"
          }
        ]
      })
    );

    expect(result.notChecked).toEqual([{ check: "test", reason: "npm-test unavailable" }]);
  });

  it("names the check itself when the verdict lists no skipped part", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: [],
        summary: "Project verification partial — no checks ran successfully.",
        checks: []
      })
    );

    expect(result.notChecked).toEqual([
      {
        check: "workspace_verify_project",
        reason: "Project verification partial — no checks ran successfully."
      }
    ]);
  });

  it("is skipped where the project has nothing for any part", () => {
    const verdict = (missing: object) =>
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: [],
        summary: "Project verification partial — no checks ran successfully.",
        checks: [
          { check: "eslint", success: true, skipped: true, notApplicable: true },
          { check: "test", success: true, skipped: true, ...missing }
        ]
      });
    const none = buildCheckResult(CHECK, verdict({ notApplicable: true }));
    expect(none).toMatchObject({ skipped: true, success: true });
    expect(none.notChecked).toBeUndefined();

    const broken = buildCheckResult(CHECK, verdict({ skipReason: "gradle unavailable" }));
    expect(broken.skipped).toBeUndefined();
    expect(broken.notChecked).toEqual([{ check: "test", reason: "gradle unavailable" }]);
  });

  it("clips a long skip reason", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: [],
        checks: [{ check: "lint", skipped: true, skipReason: "x".repeat(400) }]
      })
    );

    expect(result.notChecked?.[0]?.reason.length).toBeLessThanOrEqual(120);
  });

  it("reports findings and no not-checked list when a check failed", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: false,
        partial: true,
        failed_checks: ["lint"],
        summary: "Project verification failed: lint.",
        checks: [
          { check: "lint", success: false, output: "src/app.ts:3 unused variable" },
          { check: "test", success: true, skipped: true, skipReason: "no test script" }
        ]
      })
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]!.message).toContain("lint");
    expect(result.notChecked).toBeUndefined();
  });

  it("carries neither on a passing verdict", () => {
    const result = buildCheckResult(
      CHECK,
      JSON.stringify({
        success: true,
        partial: false,
        summary: "Project verification passed.",
        checks: [{ check: "lint", success: true, skipped: true, skipReason: "no eslint config" }]
      })
    );

    expect(result.success).toBe(true);
    expect(result.findings).toEqual([]);
    expect(result.notChecked).toBeUndefined();
  });
});
