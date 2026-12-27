import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { permissionAskFlags } from "./permission-ask-flags.js";

describe("permissionAskFlags", () => {
  it("lets a plain ask be allowed", () => {
    expect(permissionAskFlags({})).toEqual({ canAllow: true, refused: false, flagged: false });
    expect(permissionAskFlags({ safetyWarning: "" }).flagged).toBe(false);
  });

  it("flags a warned ask without refusing it", () => {
    for (const safetyLevel of ["destructive", "secret_exposure"]) {
      expect(permissionAskFlags({ safetyLevel, safetyWarning: "Deletes files" })).toEqual({
        canAllow: true,
        refused: false,
        flagged: true
      });
    }
  });

  it("refuses a secret write outright", () => {
    expect(permissionAskFlags({ safetyLevel: "secret_write", safetyWarning: "Writes" })).toEqual({
      canAllow: false,
      refused: true,
      flagged: true
    });
  });
});

interface ApprovalCase {
  name: string;
  safetyLevel: string | null;
  safetyWarning: string | null;
  expect: { canAllow: boolean; denyIsDefault: boolean };
}

describe("the approval cases the apps share", () => {
  const { approvals } = JSON.parse(
    readFileSync(new URL("../../../../../contracts/companion-asks.json", import.meta.url), "utf8")
  ) as { approvals: ApprovalCase[] };

  it.each(approvals)("$name", ({ safetyLevel, safetyWarning, expect: wanted }) => {
    const flags = permissionAskFlags({
      ...(safetyLevel ? { safetyLevel } : {}),
      ...(safetyWarning !== null ? { safetyWarning } : {})
    });
    expect(flags.canAllow).toBe(wanted.canAllow);
    expect(flags.flagged).toBe(wanted.denyIsDefault);
  });
});
