import { describe, expect, it } from "vitest";

import { resolvePostLoopTraceOutcome, shouldOverrideTraceWithCancel } from "./post-loop-outcome.js";

describe("resolvePostLoopTraceOutcome (L8)", () => {
  it("keeps a graceful soft-stop as blocked when abort arrives late", () => {
    expect(resolvePostLoopTraceOutcome({ runBlocked: true, aborted: true })).toBe("blocked");
  });

  it("cancels only when the run was not already blocked", () => {
    expect(resolvePostLoopTraceOutcome({ runBlocked: false, aborted: true })).toBe("cancelled");
  });

  it("completes when neither blocked nor aborted", () => {
    expect(resolvePostLoopTraceOutcome({ runBlocked: false, aborted: false })).toBe("completed");
  });
});

describe("shouldOverrideTraceWithCancel (L8)", () => {
  it("does not overwrite blocked with cancelled in finally", () => {
    expect(shouldOverrideTraceWithCancel({ aborted: true, traceOutcome: "blocked" })).toBe(false);
  });

  it("still cancels an in-flight completed path on abort", () => {
    expect(shouldOverrideTraceWithCancel({ aborted: true, traceOutcome: "completed" })).toBe(true);
  });
});
