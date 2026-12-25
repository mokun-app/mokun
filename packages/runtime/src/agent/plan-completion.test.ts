import { rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "./evidence/verification-evidence.js";
import {
  evaluatePlanCompletion,
  planCompleteAdvisory,
  listOpenPlanWorkItems,
  classifyStructuralPlanOpenWork
} from "./plan-completion.js";
import type { SlicePlanState } from "./workplan/slice-orchestrator.js";
import { makeTempDir } from "@mokun/core/test-support";

let root: string;

const collectStructuralPlanOpenWork = async (
  input: Parameters<typeof classifyStructuralPlanOpenWork>[0]
) => (await classifyStructuralPlanOpenWork(input)).openWork;

beforeEach(async () => {
  root = await makeTempDir("mokun-plan-complete-");
  await mkdir(path.join(root, ".mokun"), { recursive: true });
  await writeFile(path.join(root, "index.html"), "<html></html>");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("evaluatePlanCompletion", () => {
  it("is incomplete when a later slice can still unlock", async () => {
    const state: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "core",
          title: "Core",
          allowedPatterns: ["index.html"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_web_smoke"]
        },
        {
          id: "modular",
          title: "Modular",
          allowedPatterns: ["js/**"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_web_smoke"]
        }
      ]
    };
    const ledger = new EvidenceLedger();
    const result = await evaluatePlanCompletion({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: state
    });
    expect(result.complete).toBe(false);
    expect(result.reason).toBe("slice_can_advance");
    expect(listOpenPlanWorkItems(state).map((item) => item.content)).toEqual([
      "Slice: Core",
      "Slice: Modular"
    ]);
  });

  it("is complete on last slice with fresh acceptance evidence", async () => {
    const state: SlicePlanState = {
      activeIndex: 1,
      slices: [
        {
          id: "core",
          title: "Core",
          allowedPatterns: ["index.html"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_web_smoke"]
        },
        {
          id: "verify",
          title: "Verify",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_browser_verify"]
        }
      ]
    };

    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["index.html"],
      results: [
        {
          name: "workspace_browser_verify",
          content: JSON.stringify({ success: true, behavioral_complete: true })
        }
      ]
    });

    const result = await evaluatePlanCompletion({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: state
    });
    expect(result.complete).toBe(true);
    const advisory = planCompleteAdvisory(result);
    expect(advisory.family).toBe("task_follow_up");
    expect(advisory.summary).not.toMatch(/^\[/);
    expect(advisory.requiredNextAction).toMatch(/^stop implementing/);
  });

  it("lists remaining slices as structural open work and none on the last slice", () => {
    const mid: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "a",
          title: "Foundation",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "b",
          title: "Inventory",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        }
      ]
    };
    expect(listOpenPlanWorkItems(mid)).toEqual([
      { status: "in_progress", content: "Slice: Foundation" },
      { status: "pending", content: "Slice: Inventory" }
    ]);
    expect(listOpenPlanWorkItems({ ...mid, activeIndex: 1 })).toEqual([]);
    expect(listOpenPlanWorkItems(null)).toEqual([]);
    expect(listOpenPlanWorkItems({ slices: [], activeIndex: 0 })).toEqual([]);
  });

  it("does not invent structural open work when there is no slice plan", async () => {
    const ledger = new EvidenceLedger();
    const empty = { slices: [], activeIndex: 0 } as SlicePlanState;
    expect(
      await collectStructuralPlanOpenWork({
        workspaceRoot: root,
        changedFiles: ["index.html"],
        evidenceLedger: ledger,
        slicePlanState: empty
      })
    ).toEqual([]);
    expect(
      await collectStructuralPlanOpenWork({
        workspaceRoot: root,
        changedFiles: ["index.html"],
        evidenceLedger: ledger,
        slicePlanState: null
      })
    ).toEqual([]);

    const lastWithoutChecks: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "request",
          title: "Request",
          allowedPatterns: ["*"],
          acceptanceChecks: []
        }
      ]
    };
    const completion = await evaluatePlanCompletion({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: lastWithoutChecks
    });
    expect(completion.complete).toBe(true);
    expect(completion.reason).toBe("last_slice_satisfied");
    expect(
      await collectStructuralPlanOpenWork({
        workspaceRoot: root,
        changedFiles: ["index.html"],
        evidenceLedger: ledger,
        slicePlanState: lastWithoutChecks
      })
    ).toEqual([]);
  });

  it("classifies a fresh-but-stale multi-slice cursor for bookkeeping reconciliation", async () => {
    const state: SlicePlanState = {
      activeIndex: 0,
      slices: ["foundation", "interaction", "polish"].map((id) => ({
        id,
        title: id,
        allowedPatterns: ["index.html"],
        acceptanceChecks: [],
        requiredHarnessChecks: ["workspace_browser_verify"]
      }))
    };
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["index.html"],
      results: [
        {
          name: "workspace_browser_verify",
          content: JSON.stringify({ success: true, behavioral_complete: true })
        }
      ]
    });

    const classification = await classifyStructuralPlanOpenWork({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: state,
      registryToolNames: ["workspace_browser_verify"]
    });

    expect(classification.reconciliationAvailable).toBe(true);
    expect(classification.openWork.map((item) => item.content)).toEqual([
      "Slice: foundation",
      "Slice: interaction",
      "Slice: polish"
    ]);

    await writeFile(path.join(root, "index.html"), "<html>changed after verify</html>");
    const stale = await classifyStructuralPlanOpenWork({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: state,
      registryToolNames: ["workspace_browser_verify"]
    });
    expect(stale.reconciliationAvailable).toBe(false);
    expect(stale.openWork.map((item) => item.content)).toEqual([
      "Slice: foundation",
      "Slice: interaction",
      "Slice: polish"
    ]);
  });

  it("does not let unrelated browser evidence satisfy project-verification slices", async () => {
    const state: SlicePlanState = {
      activeIndex: 0,
      slices: [
        {
          id: "implementation",
          title: "implementation",
          allowedPatterns: ["index.html"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "polish",
          title: "polish",
          allowedPatterns: ["index.html"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        }
      ]
    };
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["index.html"],
      results: [
        {
          name: "workspace_browser_verify",
          content: JSON.stringify({ success: true, behavioral_complete: true })
        }
      ]
    });

    const classification = await classifyStructuralPlanOpenWork({
      workspaceRoot: root,
      changedFiles: ["index.html"],
      evidenceLedger: ledger,
      slicePlanState: state,
      registryToolNames: ["workspace_verify_project", "workspace_browser_verify"]
    });
    expect(classification.reconciliationAvailable).toBe(false);
    expect(classification.openWork).toHaveLength(2);
  });
});

describe("classifyStructuralPlanOpenWork evidence the final tier will produce", () => {
  const lastSlice: SlicePlanState = {
    activeIndex: 0,
    slices: [
      {
        id: "build",
        title: "Build the page",
        allowedPatterns: ["index.html"],
        acceptanceChecks: [],
        requiredHarnessChecks: ["workspace_verify_project"]
      }
    ]
  };
  const base = () => ({
    workspaceRoot: root,
    changedFiles: ["index.html"],
    evidenceLedger: new EvidenceLedger(),
    slicePlanState: lastSlice,
    registryToolNames: ["workspace_verify_project"]
  });

  it("is open work while no tier will run", async () => {
    const result = await classifyStructuralPlanOpenWork(base());
    expect(result.evidencePending).toBeUndefined();
    expect(result.openWork).toEqual([
      {
        status: "in_progress",
        content: "Active slice incomplete (build): no passing workspace_verify_project yet",
        missingChecks: ["workspace_verify_project"]
      }
    ]);
  });

  it("is pending, not open, while the final tier may still produce the evidence", async () => {
    const result = await classifyStructuralPlanOpenWork({ ...base(), evidenceMayArrive: true });
    expect(result).toEqual({ openWork: [], reconciliationAvailable: false, evidencePending: true });
  });

  it("keeps later slices open whatever the tier does", async () => {
    const result = await classifyStructuralPlanOpenWork({
      ...base(),
      evidenceMayArrive: true,
      slicePlanState: {
        activeIndex: 0,
        slices: [...lastSlice.slices, { ...lastSlice.slices[0]!, id: "polish", title: "Polish" }]
      }
    });
    expect(result.evidencePending).toBeUndefined();
    expect(result.openWork.map((item) => item.content)).toEqual([
      "Slice: Build the page",
      "Slice: Polish"
    ]);
  });
});
