import { beforeEach, describe, expect, it } from "vitest";
import {
  assessVerifyFailure,
  clearVerifyFailures,
  peekVerifyFailAttemptCount,
  resetBrowserVerifyLoopTrackers
} from "./verify-loop-trackers.js";
import type { BrowserVerifyRunResult } from "./types.js";

const KEY = "/ws::index.html";

function failingResult(): BrowserVerifyRunResult {
  return {
    success: false,
    diagnosis: { root_cause: { message: "boom: page never loaded", source: "console" } }
  } as unknown as BrowserVerifyRunResult;
}

describe("verify-loop trackers", () => {
  beforeEach(() => {
    resetBrowserVerifyLoopTrackers();
  });

  it("counts repeated same-signature failures toward fixation", () => {
    expect(assessVerifyFailure(failingResult(), KEY, false).failureCount).toBe(1);
    expect(assessVerifyFailure(failingResult(), KEY, false).failureCount).toBe(2);
    expect(assessVerifyFailure(failingResult(), KEY, false).assertFixating).toBe(true);
  });

  it("thaws the brake on a passing run (fail, pass, fail starts fresh)", () => {
    expect(assessVerifyFailure(failingResult(), KEY, false).failureCount).toBe(1);
    expect(assessVerifyFailure(failingResult(), KEY, false).failureCount).toBe(2);
    expect(peekVerifyFailAttemptCount("/ws", "index.html")).toBe(2);

    clearVerifyFailures(KEY);

    // Without the decay the next failure was the third (instant fixation)
    // and the attempt map stayed full until the 15-minute window rolled.
    expect(peekVerifyFailAttemptCount("/ws", "index.html")).toBe(0);
    const after = assessVerifyFailure(failingResult(), KEY, false);
    expect(after.failureCount).toBe(1);
    expect(after.failAttemptCount).toBe(1);
    expect(after.assertFixating).toBe(false);
  });

  it("keeps infra failures from counting (unchanged contract)", () => {
    expect(assessVerifyFailure(failingResult(), KEY, true).failureCount).toBe(0);
  });
});
