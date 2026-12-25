import { describe, expect, it } from "vitest";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { evaluateSliceAcceptanceFromEvidence } from "./slice-acceptance.js";
import type { WorkSlice } from "./workplan/slice-orchestrator.js";
import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "./evidence/verification-evidence.js";
import { RequirementStore } from "./evidence/requirement-store.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("slice-acceptance", () => {
  it("requires fresh pass evidence for every required check before a slice is satisfied", async () => {
    const root = await makeTempDir("mokun-slice-partial-");
    await writeFile(path.join(root, "app.ts"), "export const app = true;\n");
    const slice: WorkSlice = {
      id: "slice-1",
      title: "Test slice",
      allowedPatterns: ["*"],
      acceptanceChecks: ["Run workspace_verify_project"],
      requiredHarnessChecks: ["workspace_verify_project", "workspace_quality_scan"]
    };
    const ledger = new EvidenceLedger();
    try {
      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: ["app.ts"],
        results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: true }) }]
      });
      const partial = await evaluateSliceAcceptanceFromEvidence({
        slice,
        ledger,
        workspaceRoot: root,
        changedFiles: ["app.ts"]
      });
      expect(partial.satisfied).toBe(false);
      expect(partial.missing).toContain("workspace_quality_scan");

      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: ["app.ts"],
        results: [{ name: "workspace_quality_scan", content: JSON.stringify({ success: true }) }]
      });
      expect(
        (
          await evaluateSliceAcceptanceFromEvidence({
            slice,
            ledger,
            workspaceRoot: root,
            changedFiles: ["app.ts"]
          })
        ).satisfied
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not let a failed check satisfy slice acceptance, then accepts a fresh pass", async () => {
    const root = await makeTempDir("mokun-slice-evidence-");
    await writeFile(path.join(root, "app.ts"), "export const app = true;\n");
    const slice: WorkSlice = {
      id: "slice-evidence",
      title: "Evidence slice",
      allowedPatterns: ["*"],
      acceptanceChecks: [],
      requiredHarnessChecks: ["workspace_verify_project"]
    };
    const ledger = new EvidenceLedger();
    const requirements = new RequirementStore();
    try {
      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: ["app.ts"],
        results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: false }) }]
      });
      expect(
        (
          await evaluateSliceAcceptanceFromEvidence({
            slice,
            ledger,
            workspaceRoot: root,
            changedFiles: ["app.ts"],
            requirements
          })
        ).satisfied
      ).toBe(false);
      expect(requirements.all()).toHaveLength(1);

      await recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: ["app.ts"],
        results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: true }) }]
      });
      expect(
        (
          await evaluateSliceAcceptanceFromEvidence({
            slice,
            ledger,
            workspaceRoot: root,
            changedFiles: ["app.ts"],
            requirements
          })
        ).satisfied
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("slice acceptance is registry-aware (W2)", () => {
  const slice = {
    id: "s1",
    title: "Add the HUD",
    allowedPatterns: ["*"],
    acceptanceChecks: ["workspace_browser_verify passes"],
    requiredHarnessChecks: ["workspace_browser_verify"]
  } as never;

  it("demands the check when its tool is registered", async () => {
    const result = await evaluateSliceAcceptanceFromEvidence({
      slice,
      ledger: new EvidenceLedger(),
      workspaceRoot: "/tmp",
      changedFiles: ["index.html"],
      registryToolNames: ["workspace_browser_verify"]
    });
    expect(result.satisfied).toBe(false);
    expect(result.missing).toContain("workspace_browser_verify");
  });

  it("does not demand evidence from a tool that is not on the surface", async () => {
    const result = await evaluateSliceAcceptanceFromEvidence({
      slice,
      ledger: new EvidenceLedger(),
      workspaceRoot: "/tmp",
      changedFiles: ["index.html"],
      registryToolNames: ["shell_exec", "workspace_read"]
    });
    // A block here would be unresolvable by construction — the model has no way
    // to produce browser evidence without the browser tool.
    expect(result.satisfied).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it("keeps the old behaviour when the registry is unknown", async () => {
    const result = await evaluateSliceAcceptanceFromEvidence({
      slice,
      ledger: new EvidenceLedger(),
      workspaceRoot: "/tmp",
      changedFiles: ["index.html"]
    });
    expect(result.satisfied).toBe(false);
  });
});

describe("slice evidence is scoped to the slice (W1)", () => {
  const uiSlice = {
    id: "s-ui",
    title: "Build the HUD",
    allowedPatterns: ["ui/**"],
    acceptanceChecks: [],
    requiredHarnessChecks: ["workspace_verify_project"]
  } as never;

  async function seedPass(root: string, files: string[]): Promise<EvidenceLedger> {
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: files,
      results: [{ name: "workspace_verify_project", content: JSON.stringify({ success: true }) }]
    });
    return ledger;
  }

  it("survives a change to a file the slice does not cover", async () => {
    const root = await makeTempDir("mokun-w1-");
    try {
      await writeFile(path.join(root, "ui.ts"), "export const ui = 1;\n");
      await writeFile(path.join(root, "docs.md"), "# notes\n");
      // Evidence recorded while only the UI file had changed…
      const ledger = await seedPass(root, ["ui.ts"]);

      // …then an unrelated doc is touched, so `changedFiles` grows.
      const result = await evaluateSliceAcceptanceFromEvidence({
        slice: { ...(uiSlice as object), allowedPatterns: ["ui.ts"] } as never,
        ledger,
        workspaceRoot: root,
        changedFiles: ["ui.ts", "docs.md"],
        registryToolNames: ["workspace_verify_project"]
      });

      expect(
        result.satisfied,
        "a doc edit must not invalidate evidence about the slice's own files"
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("still goes stale when a file the slice DOES cover changes", async () => {
    const root = await makeTempDir("mokun-w1-stale-");
    try {
      await writeFile(path.join(root, "ui.ts"), "export const ui = 1;\n");
      const ledger = await seedPass(root, ["ui.ts"]);

      await writeFile(path.join(root, "ui.ts"), "export const ui = 2;\n");
      const result = await evaluateSliceAcceptanceFromEvidence({
        slice: { ...(uiSlice as object), allowedPatterns: ["ui.ts"] } as never,
        ledger,
        workspaceRoot: root,
        changedFiles: ["ui.ts"],
        registryToolNames: ["workspace_verify_project"]
      });

      expect(result.satisfied, "the invalidation that was always correct must stay").toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("a slice without a declared scope falls back instead of throwing", () => {
  it("treats a missing allowedPatterns as no narrowing", async () => {
    const root = await makeTempDir("mokun-w1-noscope-");
    try {
      await writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
      const result = await evaluateSliceAcceptanceFromEvidence({
        // Deliberately missing `allowedPatterns` — the shape a slice restored
        // from an older session can have.
        slice: { id: "s", title: "t", acceptanceChecks: [] } as never,
        ledger: new EvidenceLedger(),
        workspaceRoot: root,
        changedFiles: ["a.ts"],
        registryToolNames: ["workspace_verify_project"]
      });
      expect(result.satisfied).toBe(false);
      expect(result.missing).toEqual(["workspace_verify_project"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
