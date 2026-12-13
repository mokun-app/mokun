import { describe, expect, it } from "vitest";
import {
  buildStructuredVerificationControl,
  evaluateQaBlockerProgress,
  expandVerifyProjectFindings,
  extractPathFromCheckOutput,
  fingerprintBlockerTexts,
  fingerprintVerificationBlockers,
  rankVerificationFailures,
  renderVerificationEnablementControl,
  resolveQaNudgeAllowance
} from "./verification-enablement.js";

describe("verification-enablement", () => {
  it("extracts tsc-style paths from check output", () => {
    expect(extractPathFromCheckOutput("src/app/page.tsx(75,92): error TS1005: ',' expected.")).toBe(
      "src/app/page.tsx"
    );
  });

  it("ranks failures by check family, never by the user's wording", () => {
    const failures = [
      { check: "some-tool-build", success: false, summary: "build failed", findings: [] },
      { check: "orm-validate", success: false, summary: "schema invalid", findings: [] },
      { check: "eslint", success: false, summary: "lint failed", findings: [] }
    ];
    expect(rankVerificationFailures(failures).map((r) => r.check)).toEqual([
      "eslint",
      "orm-validate",
      "some-tool-build"
    ]);
  });

  it("expands verify_project aggregate summaries into sub-findings", () => {
    const expanded = expandVerifyProjectFindings({
      check: "workspace_verify_project",
      success: false,
      summary: "Project verification failed: typecheck, eslint, prisma-validate, next-build.",
      findings: []
    });
    expect(expanded.findings.map((f) => f.message)).toEqual([
      "typecheck failed",
      "eslint failed",
      "prisma-validate failed",
      "next-build failed"
    ]);
  });

  it("detects improved blocker fingerprints", () => {
    const first = fingerprintVerificationBlockers([
      {
        check: "workspace_contract_check",
        success: false,
        summary: "6 errors",
        findings: [{ message: "a" }, { message: "b" }]
      },
      {
        check: "workspace_verify_project",
        success: false,
        summary: "failed",
        findings: [{ message: "typecheck failed" }]
      }
    ]);
    const second = fingerprintVerificationBlockers([
      {
        check: "workspace_contract_check",
        success: false,
        summary: "6 errors",
        findings: [{ message: "a" }, { message: "b" }]
      }
    ]);
    expect(evaluateQaBlockerProgress(first, second)).toBe("improved");
    expect(evaluateQaBlockerProgress(first, first)).toBe("same");
  });

  it("allows a fresh stalled budget after fingerprint improvement", () => {
    expect(
      resolveQaNudgeAllowance({
        progress: "improved",
        stalledAttemptsAfterThis: 1,
        absoluteAttemptsAfterThis: 3
      })
    ).toEqual({ allowed: true, resetStalledBudget: true });
    expect(
      resolveQaNudgeAllowance({
        progress: "same",
        stalledAttemptsAfterThis: 3,
        absoluteAttemptsAfterThis: 3
      }).allowed
    ).toBe(false);
    expect(
      resolveQaNudgeAllowance({
        progress: "improved",
        stalledAttemptsAfterThis: 1,
        absoluteAttemptsAfterThis: 6
      }).allowed
    ).toBe(false);
  });

  it("renders one recovery voice without repair-packet JSON", () => {
    const control = buildStructuredVerificationControl({
      summary: "Final auto-verification found remaining failures.",
      report: {
        allPassed: false,
        repairPacket: null,
        results: [
          {
            check: "workspace_verify_project",
            success: false,
            summary: "Project verification failed: typecheck, eslint.",
            findings: [
              {
                message: "typecheck: src/app/page.tsx(1,1): error TS2304",
                file: "src/app/page.tsx"
              }
            ]
          }
        ]
      }
    });
    const rendered = renderVerificationEnablementControl(control);
    expect(rendered).toContain("[RECOVERY MODE: verification_blocked]");
    expect(rendered).toContain("Primary blocker");
    expect(rendered).toContain("src/app/page.tsx");
    expect(rendered).toContain("Evidence:");
    expect(rendered).not.toContain("REPAIR PACKET");
    expect(rendered).not.toContain("AUTO VERIFY");
    expect(control.primaryCheck).toBe("workspace_verify_project");
    expect(control.targets).toContain("src/app/page.tsx");
  });

  describe("evaluateQaBlockerProgress verdicts", () => {
    const fp = (checks: Record<string, string[]>) =>
      fingerprintVerificationBlockers(
        Object.entries(checks).map(([check, messages]) => ({
          check,
          success: false,
          summary: "failed",
          findings: messages.map((message) => ({ message }))
        }))
      );

    it("does not refund the budget when a fixed check is outweighed by new findings", () => {
      const before = fp({ typecheck: ["t1"], lint: ["l1"] });
      const after = fp({ lint: ["l1", "n1", "n2", "n3", "n4", "n5"] });
      expect(evaluateQaBlockerProgress(before, after)).toBe("regressed");
    });

    it("counts a shrink in both dimensions as improved", () => {
      const before = fp({ typecheck: ["t1", "t2"], lint: ["l1"] });
      const after = fp({ typecheck: ["t1"] });
      expect(evaluateQaBlockerProgress(before, after)).toBe("improved");
    });

    it("counts fewer findings under the same checks as improved", () => {
      const before = fp({ typecheck: ["t1", "t2", "t3"] });
      const after = fp({ typecheck: ["t1"] });
      expect(evaluateQaBlockerProgress(before, after)).toBe("improved");
    });

    it("counts a new check as regressed even when findings shrink", () => {
      const before = fp({ typecheck: ["t1", "t2", "t3"] });
      const after = fp({ typecheck: ["t1"], lint: ["l1"] });
      expect(evaluateQaBlockerProgress(before, after)).toBe("regressed");
    });

    it("treats swapped blockers at equal counts as regressed", () => {
      const before = fp({ typecheck: ["t1"] });
      const after = fp({ typecheck: ["t2"] });
      expect(evaluateQaBlockerProgress(before, after)).toBe("regressed");
    });

    it("treats an identical fingerprint as same", () => {
      const before = fp({ typecheck: ["t1"], lint: ["l1"] });
      expect(evaluateQaBlockerProgress(before, fp({ typecheck: ["t1"], lint: ["l1"] }))).toBe(
        "same"
      );
    });
  });

  describe("fingerprintBlockerTexts", () => {
    it("feeds text blockers through the same progress check as check results", () => {
      const before = fingerprintBlockerTexts("strict_done", [
        "Acceptance contract has unmet criteria.",
        "No verification evidence for src/app/page.tsx."
      ]);
      const after = fingerprintBlockerTexts("strict_done", [
        "Acceptance contract has unmet criteria."
      ]);
      expect(evaluateQaBlockerProgress(before, after)).toBe("improved");
      expect(evaluateQaBlockerProgress(before, before)).toBe("same");
    });

    it("treats whitespace-only reformatting of the same blocker as no progress", () => {
      const before = fingerprintBlockerTexts("qa_fix_messages", ["run  typecheck\nand repair"]);
      const after = fingerprintBlockerTexts("qa_fix_messages", ["run typecheck and repair"]);
      expect(evaluateQaBlockerProgress(before, after)).toBe("same");
    });

    it("collapses duplicates and ignores blank blockers", () => {
      const fingerprint = fingerprintBlockerTexts("strict_done", ["same", "same", "   "]);
      expect(fingerprint.findingKeys).toEqual(["strict_done:same"]);
      expect(fingerprint.checks).toEqual(["strict_done"]);
    });

    it("has no checks when nothing is blocking", () => {
      expect(fingerprintBlockerTexts("strict_done", []).checks).toEqual([]);
    });
  });
});
