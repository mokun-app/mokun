import { describe, expect, it } from "vitest";
import { parseProjectVerifyResult } from "./project-verify-result.js";

describe("parseProjectVerifyResult", () => {
  it("marks partial when success true but partial flag set", () => {
    const raw = JSON.stringify({
      success: false,
      partial: true,
      summary: "partial run",
      executed_count: 1,
      skipped_count: 4,
      failed_checks: []
    });
    const parsed = parseProjectVerifyResult(raw);
    expect(parsed.partial).toBe(true);
    expect(parsed.success).toBe(false);
  });
});
