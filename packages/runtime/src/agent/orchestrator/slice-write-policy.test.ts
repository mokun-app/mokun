import { describe, expect, it } from "vitest";
import {
  evaluateSliceWriteViolation,
  sliceScopeAdvisory,
  suggestSliceAlternative,
  SLICE_WRITE_TOOLS
} from "./slice-write-policy.js";

describe("slice-write-policy", () => {
  it("includes slice write tool names", () => {
    expect(SLICE_WRITE_TOOLS.has("workspace_append")).toBe(true);
    expect(SLICE_WRITE_TOOLS.has("shell_exec")).toBe(false);
  });

  it("evaluateSliceWriteViolation steers out-of-slice paths (no write firewall)", () => {
    const slice = {
      id: "runnable-core",
      title: "Runnable core",
      allowedPatterns: ["index.html", "css/**", "js/**"],
      acceptanceChecks: []
    };
    expect(evaluateSliceWriteViolation("js/main.js", slice)).toBeNull();
    expect(evaluateSliceWriteViolation("js/engine.js", slice)).toBeNull();
    const violation = evaluateSliceWriteViolation("docs/notes.md", slice);
    expect(violation?.path).toBe("docs/notes.md");
    expect(violation).toEqual({ path: "docs/notes.md" });
  });

  it("sliceScopeAdvisory names slice, paths and glob without fake BLOCKED", () => {
    const advisory = sliceScopeAdvisory([{ path: "src/other.ts" }], {
      id: "slice-1",
      title: "Auth slice",
      allowedPatterns: ["src/auth/**"],
      acceptanceChecks: []
    });
    expect(advisory.summary).toContain("Auth slice");
    expect(advisory.summary).toContain("src/other.ts");
    expect(advisory.evidenceScope).toBe("src/auth/**");
    expect(JSON.stringify(advisory)).not.toContain("BLOCKED");
    expect(advisory.exitCondition).toContain("verification/quality tool cited");
  });

  it("suggests a concrete allowed path when basename matches", () => {
    const slice = {
      id: "auth-slice",
      title: "Auth slice",
      allowedPatterns: ["src/auth/service.ts", "src/auth/types.ts"],
      acceptanceChecks: []
    };
    expect(suggestSliceAlternative("src/other/service.ts", slice)).toBe("src/auth/service.ts");
    const violation = evaluateSliceWriteViolation("src/other/service.ts", slice);
    expect(violation?.suggestion).toBe("src/auth/service.ts");
    expect(sliceScopeAdvisory([violation!], slice).summary).toContain("`src/auth/service.ts`");
  });
});
