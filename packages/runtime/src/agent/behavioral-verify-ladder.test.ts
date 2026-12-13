/**
 * Pure policy tests for the interactive-page done-evidence ladder.
 */

import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "./evidence/verification-evidence.js";
import { isBehavioralDoneEvidenceSatisfied } from "./behavioral-verify-ladder.js";
import {
  parseBrowserVerifyEvidenceWaiver,
  shouldRecordBrowserVerifyAsEvidenceSkip
} from "../tools/browser-verify/verify-evidence.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("behavioral verify ladder", () => {
  it("detects fixation waiver markers", () => {
    expect(
      parseBrowserVerifyEvidenceWaiver(
        JSON.stringify({ evidence_waiver: "verify_fixation", success: false })
      )
    ).toBe("verify_fixation");
    expect(
      parseBrowserVerifyEvidenceWaiver(
        JSON.stringify({
          success: false,
          verify_loop: { fixating: true, thrashing: false },
          next_step: "⚠ FIXATION: stop"
        })
      )
    ).toBe("verify_fixation");
    expect(shouldRecordBrowserVerifyAsEvidenceSkip('{"success":false}')).toBe(false);
  });

  it("does not accept an unreadable browser verify as a waiver beside a passing smoke", async () => {
    const root = await makeTempDir("mokun-bv-ladder-unreadable-");
    await writeFile(path.join(root, "index.html"), "<html><body>ok</body></html>", "utf8");
    const ledger = new EvidenceLedger();
    const subjects = ["index.html"];
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects,
      results: [
        { name: "workspace_web_smoke", content: JSON.stringify({ success: true, summary: "ok" }) },
        { name: "workspace_browser_verify", content: "<error>Tool failed</error>" }
      ]
    });
    expect(await isBehavioralDoneEvidenceSatisfied({ ledger, workspaceRoot: root, subjects })).toBe(
      false
    );
  });

  it("satisfies done when smoke passes and browser verify was fixation-skipped", async () => {
    const root = await makeTempDir("mokun-bv-ladder-");
    await writeFile(path.join(root, "index.html"), "<html><body>ok</body></html>", "utf8");
    const ledger = new EvidenceLedger();
    const subjects = ["index.html"];

    try {
      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects,
        results: [
          {
            name: "workspace_web_smoke",
            content: JSON.stringify({ success: true, summary: "smoke ok" })
          }
        ]
      });
      expect(
        await isBehavioralDoneEvidenceSatisfied({
          ledger,
          workspaceRoot: root,
          subjects
        })
      ).toBe(false);

      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects,
        results: [
          {
            name: "workspace_browser_verify",
            content: JSON.stringify({
              success: false,
              evidence_waiver: "verify_fixation",
              summary: "FIXATION waived",
              verify_loop: { fixating: true, thrashing: true }
            })
          }
        ]
      });

      expect(
        await isBehavioralDoneEvidenceSatisfied({
          ledger,
          workspaceRoot: root,
          subjects
        })
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
