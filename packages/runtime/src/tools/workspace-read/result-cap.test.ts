import { describe, expect, it } from "vitest";

import { capReadResult, readCharLimit, readFanoutBudget } from "./result-cap.js";

describe("capReadResult", () => {
  it("returns a read within the limit unchanged", () => {
    expect(capReadResult("a\nb", 10)).toBe("a\nb");
  });

  it("cuts at a line boundary and says how to read on", () => {
    const body = ["line one", "line two", "line three"].join("\n");
    const out = capReadResult(body, 12);
    expect(out.startsWith("line one\n[… cut at 8 of 28 chars")).toBe(true);
    expect(out).toContain("`offset`");
  });

  it("reads only usable limits", () => {
    expect(readCharLimit(9000)).toBe(9000);
    expect(readCharLimit(0)).toBeUndefined();
    expect(readCharLimit("9000")).toBeUndefined();
    expect(readFanoutBudget(5000)).toBe(5000);
    expect(readFanoutBudget(undefined)).toBeGreaterThan(0);
  });
});
