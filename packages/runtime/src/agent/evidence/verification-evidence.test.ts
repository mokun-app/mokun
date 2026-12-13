import { describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { EvidenceLedger } from "./evidence-ledger.js";
import {
  hasFreshVerificationPass,
  hasFreshVerificationSatisfied,
  hasFreshVerificationSkip,
  outcomeFromVerificationResult,
  preexistingFailureResult,
  recordVerificationEvidence,
  isBrowserVerifyInfrastructureWaived
} from "./verification-evidence.js";

describe("verification evidence — browser infra skip", () => {
  it("maps infrastructure browser failures to skip", () => {
    const parsed = outcomeFromVerificationResult(
      JSON.stringify({
        success: false,
        failure_class: "infrastructure",
        playwright_available: false,
        summary: "BROWSER VERIFY UNAVAILABLE",
        install_hint: "hint"
      })
    );
    expect(parsed.outcome).toBe("skip");
  });

  it("maps unreadable verifier output to unknown: no waiver, no product failure", () => {
    for (const raw of ["not-json at all", '{"success": tru', "<error>Tool x failed</error>"]) {
      const parsed = outcomeFromVerificationResult(raw);
      expect(parsed.outcome).toBe("unknown");
      expect(parsed.summary).toContain("unreadable");
    }
  });

  it("keeps an unrecognised-infrastructure unreadable result from satisfying evidence", async () => {
    const root = await makeTempDir("mokun-unreadable-evidence-");
    await writeFile(path.join(root, "index.html"), "<html></html>", "utf8");
    const ledger = new EvidenceLedger();
    const options = {
      ledger,
      workspaceRoot: root,
      checkId: "behavioral_verify",
      subjects: ["index.html"]
    };
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["index.html"],
      results: [{ name: "behavioral_verify", content: "verifier crashed" }]
    });
    expect(ledger.all()[0]?.outcome).toBe("unknown");
    expect(await hasFreshVerificationSatisfied(options)).toBe(false);
    expect(await hasFreshVerificationPass(options)).toBe(false);
    expect(await hasFreshVerificationSkip(options)).toBe(false);
    expect(
      await isBrowserVerifyInfrastructureWaived({
        ledger,
        workspaceRoot: root,
        subjects: ["index.html"]
      })
    ).toBe(false);
  });

  it("books a pre-existing-only failure as partial, satisfied for gates but never a pass", async () => {
    const root = await makeTempDir("mokun-preexisting-evidence-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");
    const ledger = new EvidenceLedger();
    const parsed = outcomeFromVerificationResult(preexistingFailureResult("old failures only"));
    expect(parsed).toEqual({ outcome: "partial", summary: "old failures only", preexisting: true });
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["a.ts"],
      results: [{ name: "workspace_verify_project", content: preexistingFailureResult("old") }]
    });
    const record = ledger.all()[0]!;
    expect(record.outcome).toBe("partial");
    expect(record.preexisting).toBe(true);
    const options = {
      ledger,
      workspaceRoot: root,
      checkId: "workspace_verify_project",
      subjects: ["a.ts"]
    };
    expect(await hasFreshVerificationSatisfied(options)).toBe(true);
    expect(await hasFreshVerificationPass(options)).toBe(true);
    // An ordinary partial result carries no such attribution.
    expect(
      outcomeFromVerificationResult(JSON.stringify({ success: false, partial: true }))
    ).toEqual({ outcome: "partial", summary: "Verification completed." });
  });

  it("keeps product browser failures as fail", () => {
    const parsed = outcomeFromVerificationResult(
      JSON.stringify({
        success: false,
        playwright_available: true,
        failure_class: "product",
        summary: "Console errors detected."
      })
    );
    expect(parsed.outcome).toBe("fail");
  });

  it("waives browser verify when behavioral evidence is skip", async () => {
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: "/tmp",
      subjects: ["index.html"],
      results: [
        {
          name: "behavioral_verify",
          content: JSON.stringify({
            success: false,
            failure_class: "infrastructure",
            playwright_available: false,
            summary: "BROWSER VERIFY UNAVAILABLE",
            install_hint: "hint"
          })
        }
      ]
    });
    await expect(
      isBrowserVerifyInfrastructureWaived({
        ledger,
        workspaceRoot: "/tmp",
        subjects: ["index.html"]
      })
    ).resolves.toBe(true);
  });
});
