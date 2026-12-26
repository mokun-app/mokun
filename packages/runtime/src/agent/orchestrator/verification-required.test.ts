import { describe, expect, it } from "vitest";
import { requiresFinalVerificationTier } from "./phases/completion-verification.js";
import { shouldEnforceStructuralYieldGate } from "./phases/finalize-turn-open-work.js";
import { defaultTaskHarnessContext } from "../task-harness/task-harness-types.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";

describe("requiresFinalVerificationTier (H1 / M14)", () => {
  it("is false when finalQaGateMode is off (prompt eval / replay)", () => {
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    loopCtx.files.filesModifiedThisSession.set("src/a.ts", "workspace_create");
    expect(requiresFinalVerificationTier({ finalQaGateMode: "off" }, loopCtx)).toBe(false);
  });

  it.each(["local_fragile", "hosted"] as const)(
    "proportional mode runs only major evidence tiers independent of serving class (%s)",
    (servingClass) => {
      const major = new LoopTurnContext({
        responseMode: "code",
        taskHarness: { ...defaultTaskHarnessContext(), servingClass }
      });
      major.scaffold.seed({
        stackBootstrapped: false,
        scaffoldEstablished: false,
        greenfieldMode: true
      });
      expect(requiresFinalVerificationTier({ finalQaGateMode: "proportional" }, major)).toBe(true);

      const standard = new LoopTurnContext({
        responseMode: "code",
        taskHarness: { ...defaultTaskHarnessContext(), servingClass }
      });
      standard.files.filesModifiedThisSession.set("src/a.ts", "workspace_create");
      expect(requiresFinalVerificationTier({ finalQaGateMode: "proportional" }, standard)).toBe(
        false
      );
    }
  );

  it("is false for a text-only chat turn with no writes", () => {
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    expect(requiresFinalVerificationTier({ finalQaGateMode: "proportional" }, loopCtx)).toBe(false);
  });
});

describe("shouldEnforceStructuralYieldGate", () => {
  it("arms on product path when code mode wrote files (unlike the major-tier final verify)", () => {
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    loopCtx.files.filesModifiedThisSession.set("src/a.ts", "workspace_create");
    expect(shouldEnforceStructuralYieldGate({ responseMode: "code" }, loopCtx)).toBe(true);
  });

  it("arms when a slice plan is active even without writes yet", () => {
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    loopCtx.plan.setSlicePlan({
      activeIndex: 0,
      slices: [
        {
          id: "s1",
          title: "One",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "s2",
          title: "Two",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        }
      ]
    });
    expect(shouldEnforceStructuralYieldGate({ responseMode: "code" }, loopCtx)).toBe(true);
  });

  it("stays off for chat", () => {
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    loopCtx.files.filesModifiedThisSession.set("src/a.ts", "workspace_create");
    expect(shouldEnforceStructuralYieldGate({ responseMode: "chat" }, loopCtx)).toBe(false);
  });
});
