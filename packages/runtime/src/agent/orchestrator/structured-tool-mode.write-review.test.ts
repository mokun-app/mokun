import { describe, expect, it } from "vitest";
import { DEFAULT_TOOL_RISK_MAP, resolveToolRiskMapForWriteReview } from "./tool-risk-map.js";

describe("resolveToolRiskMapForWriteReview", () => {
  it("leaves defaults unchanged for off and unset", () => {
    expect(resolveToolRiskMapForWriteReview("off")).toEqual(DEFAULT_TOOL_RISK_MAP);
    expect(resolveToolRiskMapForWriteReview(undefined)).toEqual(DEFAULT_TOOL_RISK_MAP);
  });

  it("runs the checkpointed delete, move and revert without a prompt by default", () => {
    for (const tool of ["workspace_delete", "workspace_move", "workspace_revert"]) {
      expect(DEFAULT_TOOL_RISK_MAP[tool]).toBe("low");
    }
  });

  it("elevates content writes to medium when mode is all", () => {
    const map = resolveToolRiskMapForWriteReview("all");
    expect(map.workspace_create).toBe("medium");
    expect(map.workspace_replace).toBe("medium");
    expect(map.workspace_delete).toBe("medium");
  });

  it("asks for delete and move under risky, not for content edits or revert", () => {
    const map = resolveToolRiskMapForWriteReview("risky");
    expect(map.workspace_delete).toBe("medium");
    expect(map.workspace_move).toBe("medium");
    expect(map.workspace_create).toBe("low");
    expect(map.workspace_revert).toBe("low");
  });
});
