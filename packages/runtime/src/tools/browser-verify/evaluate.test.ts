import { describe, expect, it } from "vitest";
import { runEvaluateItems, type BrowserVerifyPage } from "./evaluate.js";

function pageRunningInPlace(): BrowserVerifyPage {
  return { evaluate: async (fn, arg) => (fn as (a: unknown) => unknown)(arg) } as BrowserVerifyPage;
}

describe("runEvaluateItems", () => {
  it("reports the thrown message of a failing expression", async () => {
    const [result] = await runEvaluateItems(pageRunningInPlace(), [
      { expression: "throw new Error('tab bar missing')", label: "tabs" }
    ]);
    expect(result).toMatchObject({ success: false, label: "tabs" });
    expect(result?.error).toContain("tab bar missing");
  });

  it("awaits promises and reads truthiness as success", async () => {
    const results = await runEvaluateItems(pageRunningInPlace(), [
      { expression: "Promise.resolve(1)" },
      { expression: "0" }
    ]);
    expect(results.map((r) => r.success)).toEqual([true, false]);
    expect(results[0]?.value).toBe(1);
  });

  it("says what a falsy check returned", async () => {
    const results = await runEvaluateItems(pageRunningInPlace(), [
      { expression: "globalThis.towers?.length" },
      { expression: "0" },
      { expression: "''" }
    ]);
    expect(results.map((r) => r.error)).toEqual([
      "returned undefined, and a check must be truthy",
      "returned 0, and a check must be truthy",
      "returned an empty string, and a check must be truthy"
    ]);
  });
});
