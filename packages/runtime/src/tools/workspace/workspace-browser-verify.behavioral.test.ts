import { describe, expect, it } from "vitest";
import { isBehavioralVerifyComplete } from "../../agent/evidence/browser-verify-evidence.js";

describe("isBehavioralVerifyComplete", () => {
  it("rejects shallow pass when console errors are present", () => {
    expect(
      isBehavioralVerifyComplete({
        success: true,
        console_errors: ["WebGPU adapter missing"],
        evaluate_results: [{ success: true, label: "body visible" }]
      })
    ).toBe(false);
  });

  it("rejects pass when an evaluate threw, and does not read page words", () => {
    expect(
      isBehavioralVerifyComplete({
        success: true,
        click_results: [{ success: true }],
        evaluate_results: [{ success: true, error: "TypeError: adapter is null" }]
      })
    ).toBe(false);
    // A page that says "error" in its own words is content, in any language.
    expect(
      isBehavioralVerifyComplete({
        success: true,
        click_results: [{ success: true }],
        evaluate_results: [{ success: true, value: "Fehlerbericht · エラー一覧" }]
      })
    ).toBe(true);
  });

  it("accepts a real interaction pass", () => {
    expect(
      isBehavioralVerifyComplete({
        success: true,
        click_results: [{ success: true }],
        evaluate_results: [{ success: true, value: "ok" }]
      })
    ).toBe(true);
  });
});
