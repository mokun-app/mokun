import { describe, expect, it } from "vitest";

import { actionResultOf } from "./desktop-bridge.js";

describe("actionResultOf", () => {
  it("reads a bare action result (what the save-dialog / grant commands return)", () => {
    expect(actionResultOf({ success: true, outputPath: "/tmp/a.zip" })).toEqual({
      success: true,
      outputPath: "/tmp/a.zip"
    });
    expect(actionResultOf({ success: false, cancelled: true })).toEqual({
      success: false,
      cancelled: true
    });
  });

  it("unwraps an IPC envelope", () => {
    expect(actionResultOf({ id: "x", result: { success: true, skillId: "s" } })).toEqual({
      success: true,
      skillId: "s"
    });
  });

  it("treats null / non-objects as an empty result", () => {
    expect(actionResultOf(null)).toEqual({});
    expect(actionResultOf("nope")).toEqual({});
  });
});
