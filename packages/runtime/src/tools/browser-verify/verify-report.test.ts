import { describe, expect, it } from "vitest";

import type { BrowserVerifyRunResult } from "./types.js";
import { buildVerifyReport, type VerifyReportInput } from "./verify-report.js";

function input(over: {
  message: string;
  label: string;
  fixating: boolean;
  thrashing: boolean;
}): VerifyReportInput {
  return {
    result: { success: false, error: "assertions failed" } as unknown as BrowserVerifyRunResult,
    mode: "verify",
    ephemeral: false,
    target: { url: "http://localhost:1/", htmlPath: "index.html", ephemeralPort: null },
    screenshotRel: undefined,
    behavioralComplete: false,
    infraUnavailable: false,
    staticFallback: undefined,
    merge: { recipeMerged: false, autoMergedAsserts: [], autoMergedInteractions: [] },
    failure: {
      rootCause: { message: over.message, source: "app.js:3" } as never,
      rootSource: "app.js:3",
      assertSig: `assert:${over.label}`,
      failureSignature: over.message,
      failureCount: over.fixating ? 3 : 1,
      failAttemptCount: over.thrashing ? 5 : 1,
      assertFixating: over.fixating,
      thrashing: over.thrashing,
      fixating: over.fixating || over.thrashing
    }
  };
}

describe("buildVerifyReport", () => {
  it.each([
    ["TypeError: x is undefined", "after interaction"],
    ["TypeError: 値が未定義です", "操作後のカウント"],
    ["Ошибка: значение не определено", "после нажатия"]
  ])("reports a loop as counts and the waiver, not as prose (%s)", (message, label) => {
    const report = JSON.parse(
      buildVerifyReport(input({ message, label, fixating: true, thrashing: true }))
    ) as Record<string, unknown> & { verify_loop: Record<string, unknown>; next_step: string };
    expect(report.verify_loop).toMatchObject({ fixating: true, thrashing: true });
    expect(report.evidence_waiver).toBe("verify_fixation");
    expect(report.tip_fixation).toBeUndefined();
    expect(report.next_step).toContain(message);
    expect(report.next_step).not.toMatch(/FIXATION|LOOP CAP|phase-wrong/);
  });

  it("gives the same next step whatever language the assert label is in", () => {
    const steps = ["after interaction", "操作後", "после нажатия"].map(
      (label) =>
        (
          JSON.parse(
            buildVerifyReport(input({ message: "boom", label, fixating: false, thrashing: false }))
          ) as { next_step: string }
        ).next_step
    );
    expect(new Set(steps).size).toBe(1);
  });
});
