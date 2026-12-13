import { describe, expect, it } from "vitest";
import {
  APPROVAL_MODES,
  approvalModeChrome,
  DEFAULT_APPROVAL_MODE,
  readApprovalMode
} from "./approval-mode.js";

describe("approval mode", () => {
  it("reads the runtime modes and defaults anything else to accept-edits", () => {
    for (const mode of APPROVAL_MODES) expect(readApprovalMode(mode)).toBe(mode);
    expect(DEFAULT_APPROVAL_MODE).toBe("accept-edits");
    expect(readApprovalMode(undefined)).toBe("accept-edits");
    expect(readApprovalMode(null)).toBe("accept-edits");
    expect(readApprovalMode("yolo")).toBe("accept-edits");
    expect(readApprovalMode(3)).toBe("accept-edits");
  });

  it("labels every mode", () => {
    expect(APPROVAL_MODES.map((mode) => approvalModeChrome(mode).label)).toEqual([
      "Ask before edits",
      "Accept edits",
      "Full auto",
      "Plan"
    ]);
  });
});
