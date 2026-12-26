import { beforeEach, describe, expect, it, vi } from "vitest";

const probes = vi.hoisted(() => ({ order: [] as string[] }));

vi.mock("./tool-call/tool-call-post-effects-qa-evidence.js", () => ({
  applyQaEvidenceAndShellEffects: vi.fn(async () => {
    probes.order.push("evidence");
  })
}));
vi.mock("./tool-call/tool-call-post-effects-background-wait.js", () => ({
  applyBackgroundWaitEscalation: vi.fn()
}));
vi.mock("./turn-budget-rollback.js", () => ({
  didOnlyRefuseAndNeverRun: vi.fn(() => false),
  rollbackDeniedBudgets: vi.fn()
}));
vi.mock("./tool-call/tool-call-post-effects-workplan.js", () => ({
  advanceSliceFromToolEvidence: vi.fn(async () => {
    probes.order.push("slice");
  }),
  applyWorkplanToolEffects: vi.fn(async () => {
    probes.order.push("workplan");
  })
}));
vi.mock("./tool-call/tool-call-post-effects-edit-recovery.js", () => ({
  applyEditFailureTracking: vi.fn(async () => undefined),
  trackWorkspaceReadEffects: vi.fn()
}));
vi.mock("./tool-call/tool-call-post-effects-signals.js", () => ({
  applyBootstrapAndVerifySignals: vi.fn(),
  applyToolchainInstallSignals: vi.fn(async () => undefined)
}));
vi.mock("./tool-call/tool-call-post-effects-browser-verify.js", () => ({
  applyBrowserVerifyRecoveryEffects: vi.fn(async () => undefined)
}));
vi.mock("./tool-call/tool-call-post-effects-writes.js", () => ({
  settlePreviewedWrites: vi.fn(),
  bookObservedToolWrites: vi.fn(() => {
    probes.order.push("book");
  }),
  collectAndAnnounceWrites: vi.fn((ctx: any) => {
    probes.order.push("observe");
    if (
      ctx.compactedResults.some((result: any) =>
        result.compactedContent.includes('"committed":false')
      )
    ) {
      return null;
    }
    ctx.loopCtx.files.filesModifiedThisSession.set("src/app.ts", "workspace_create");
    return { successfulWrites: [{ path: "src/app.ts", toolName: "workspace_create" }] };
  })
}));
vi.mock("./tool-call/tool-call-post-effects-write-verify.js", () => ({
  applyPostWriteVerification: vi.fn(async (ctx: any) => {
    probes.order.push("verify");
    ctx.loopCtx.verify.recordFinalAutoVerify(true);
  })
}));
vi.mock("./tool-call/tool-call-post-effects-loop-failure.js", () => ({
  applyFailureLoopRecovery: vi.fn(() => "none")
}));
vi.mock("./tool-call/tool-call-post-effects-discovery-craft.js", () => ({
  applyDiscoveryCraftPostEffects: vi.fn()
}));
vi.mock("./tool-call/tool-call-post-effects-nested-instructions.js", () => ({
  applyNestedInstructionAdmits: vi.fn()
}));

import { applyRegularToolPostEffects } from "./tool-call/tool-call-post-effects.js";
import { applyPostWriteVerification } from "./tool-call/tool-call-post-effects-write-verify.js";
import { collectAndAnnounceWrites } from "./tool-call/tool-call-post-effects-writes.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";

function options(servingClass: "local_fragile" | "hosted", hookRun: () => Promise<any>) {
  const loopCtx = new LoopTurnContext({
    responseMode: "code",
    taskHarness: { ...defaultTaskHarnessContext(), servingClass }
  });
  return {
    loopCtx,
    input: {
      regularCalls: [
        {
          id: "write-1",
          type: "function" as const,
          function: {
            name: "workspace_create",
            arguments: JSON.stringify({ path: "src/app.ts", content: "export {};\n" })
          }
        }
      ],
      results: [
        {
          id: "write-1",
          name: "workspace_create",
          content: JSON.stringify({ success: true, path: "src/app.ts" }),
          provenance: {} as any
        }
      ],
      compactedResults: [
        {
          id: "write-1",
          name: "workspace_create",
          content: JSON.stringify({ success: true, path: "src/app.ts" }),
          compactedContent: JSON.stringify({ success: true, path: "src/app.ts" }),
          provenance: {} as any
        }
      ],
      role: "main" as const,
      loopCtx,
      preferredEditFormat: "replace" as const,
      workspaceRoot: "/tmp",
      history: {
        addMessage: vi.fn()
      } as any,
      loopGuard: {} as any,
      requestLoopRecovery: () => ({
        kind: "loop_recovery" as const,
        subject: "x",
        causeCode: "x",
        budgetKey: "loop_global",
        scopeId: "submit-1",
        cause: "x",
        remedy: "x",
        scope: "submit" as const,
        attempt: 1,
        allowed: true,
        limit: 3
      }),
      hookRunner: {
        run: async () => {
          probes.order.push("hook");
          return hookRun();
        }
      },
      resolveModelProfile: vi.fn(),
      runLoopRecovery: vi.fn(),
      sink: {
        addSystemMessage: vi.fn(),
        addStructuredControl: vi.fn()
      }
    }
  };
}

/** Observed writes are booked before evidence, workplan and slice evaluation read the ledger. */
const BATCH_ORDER = ["book", "evidence", "workplan", "slice", "observe", "verify", "hook"];

describe("PostToolBatch write-effect ordering", () => {
  beforeEach(() => {
    probes.order.length = 0;
    vi.clearAllMocks();
  });

  it.each(["local_fragile", "hosted"] as const)(
    "accounts for and verifies writes before a blocking hook (%s)",
    async (servingClass) => {
      const fixture = options(servingClass, async () => ({
        blocked: true,
        reason: "quality hook failed"
      }));

      const action = await applyRegularToolPostEffects(fixture.input);
      expect(action).toMatchObject({ kind: "stop", reason: "post_tool_hook" });
      expect(typeof action === "object" && action.kind === "stop" && action.stopText).toContain(
        "quality hook failed"
      );
      expect(probes.order).toEqual(BATCH_ORDER);
      expect(fixture.loopCtx.files.filesModifiedThisSession.get("src/app.ts")).toBe(
        "workspace_create"
      );
      expect(fixture.loopCtx.verify.lastFinalAutoVerifyPassed).toBe(true);
      expect(collectAndAnnounceWrites).toHaveBeenCalledTimes(1);
      expect(applyPostWriteVerification).toHaveBeenCalledTimes(1);
    }
  );

  it("does not let a throwing hook bypass landed-write effects", async () => {
    const fixture = options("local_fragile", async () => {
      throw new Error("hook crashed");
    });

    await expect(applyRegularToolPostEffects(fixture.input)).rejects.toThrow("hook crashed");
    expect(probes.order).toEqual(BATCH_ORDER);
    expect(fixture.loopCtx.files.filesModifiedThisSession.has("src/app.ts")).toBe(true);
  });

  it("does not invent a landed prefix for an atomic same-file batch miss", async () => {
    const hookRun = vi.fn(async () => ({ blocked: true, reason: "quality hook failed" }));
    const fixture = options("local_fragile", hookRun);
    const diagnostic = JSON.stringify({
      success: false,
      committed: false,
      matched_indices: [0],
      failed_index: 1,
      edits_applied: 0
    });
    fixture.input.results[0]!.content = diagnostic;
    fixture.input.compactedResults[0]!.content = diagnostic;
    fixture.input.compactedResults[0]!.compactedContent = diagnostic;

    await expect(applyRegularToolPostEffects(fixture.input)).resolves.toMatchObject({
      kind: "stop",
      reason: "post_tool_hook"
    });
    expect(probes.order).toEqual(["book", "evidence", "workplan", "slice", "observe", "hook"]);
    expect(fixture.loopCtx.files.filesModifiedThisSession.size).toBe(0);
    expect(collectAndAnnounceWrites).toHaveBeenCalledTimes(1);
    expect(applyPostWriteVerification).not.toHaveBeenCalled();
    expect(hookRun).toHaveBeenCalledTimes(1);
  });
});
