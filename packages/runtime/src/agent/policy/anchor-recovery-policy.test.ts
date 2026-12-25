import { describe, expect, it } from "vitest";

import { isMatchingRecoveryPath, normalizeRecoveryPath } from "./anchor-recovery-policy.js";

describe("anchor recovery policy", () => {
  it("normalizes separators and leading ./", () => {
    expect(normalizeRecoveryPath("./src\\index.html")).toBe("src/index.html");
    expect(normalizeRecoveryPath("  ")).toBeUndefined();
  });

  it("matches the guarded path only", () => {
    expect(isMatchingRecoveryPath("./index.html", "index.html")).toBe(true);
    expect(isMatchingRecoveryPath("other.html", "index.html")).toBe(false);
    expect(isMatchingRecoveryPath("index.html", undefined)).toBe(false);
  });
});
