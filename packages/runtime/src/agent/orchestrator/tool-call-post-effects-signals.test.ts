import { describe, expect, it, vi } from "vitest";

import { buildVerificationBlockedRecoveryMode } from "./recovery-mode.js";
import { buildWriteRecoveryMode } from "./recovery-mode-builders.js";
import { defaultTaskHarnessContext } from "../task-harness-types.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { applyBootstrapAndVerifySignals } from "./tool-call-post-effects-signals.js";

function makeContext(
  content: string,
  mode: NonNullable<LoopTurnContext["activeRecoveryMode"]>,
  servingClass: "local_fragile" | "hosted" = "local_fragile"
): {
  ctx: PostEffectContext;
  retireRunControl: ReturnType<typeof vi.fn>;
  loopCtx: LoopTurnContext;
} {
  const loopCtx = new LoopTurnContext({
    taskHarness: { ...defaultTaskHarnessContext(), servingClass }
  });
  expect(loopCtx.armRecoveryMode(mode).outcome).toBe("armed");
  const retireRunControl = vi.fn();
  const ctx = {
    loopCtx,
    results: [{ id: "verify-1", name: "workspace_verify_project", content }],
    sink: {
      addSystemMessage: vi.fn(),
      retireRunControl
    }
  } as unknown as PostEffectContext;
  return { ctx, retireRunControl, loopCtx };
}

describe("applyBootstrapAndVerifySignals verification recovery", () => {
  it.each(["local_fragile", "hosted"] as const)(
    "clears verification_blocked and retires the partial voice after a passing verify (%s)",
    (servingClass) => {
      const { ctx, loopCtx, retireRunControl } = makeContext(
        JSON.stringify({ success: true, summary: "all checks passed" }),
        buildVerificationBlockedRecoveryMode("Verification only partially ran."),
        servingClass
      );

      applyBootstrapAndVerifySignals(ctx);

      expect(loopCtx.activeRecoveryMode).toBeNull();
      expect(retireRunControl).toHaveBeenCalledWith("verification-partial");
    }
  );

  it("does not clear an unrelated recovery mode when verification passes", () => {
    const { ctx, loopCtx } = makeContext(
      JSON.stringify({ success: true, summary: "all checks passed" }),
      buildWriteRecoveryMode("src/app.ts")
    );

    applyBootstrapAndVerifySignals(ctx);

    expect(loopCtx.activeRecoveryMode?.kind).toBe("write_recovery");
  });

  describe("partial verify", () => {
    const partial = (failed: string[], summary: string) =>
      JSON.stringify({
        success: false,
        partial: true,
        summary,
        executed_count: 1,
        skipped_count: 2,
        failed_checks: failed
      });

    function withStructuredSink(content: string) {
      const made = makeContext(content, buildWriteRecoveryMode("src/app.ts"));
      const addStructuredControl = vi.fn();
      (made.ctx.sink as unknown as Record<string, unknown>)["addStructuredControl"] =
        addStructuredControl;
      return { ...made, addStructuredControl };
    }

    it("arms nothing when parts only could not run, and retires a stale voice", () => {
      const { ctx, loopCtx, retireRunControl, addStructuredControl } = withStructuredSink(
        partial([], "Project verification partial — no browser binary.")
      );

      applyBootstrapAndVerifySignals(ctx);

      expect(loopCtx.activeRecoveryMode?.kind).toBe("write_recovery");
      expect(addStructuredControl).not.toHaveBeenCalled();
      expect(retireRunControl).toHaveBeenCalledWith("verification-partial");
    });

    it("arms the recovery for a check that ran and failed, naming only that check", () => {
      const { ctx, loopCtx, addStructuredControl } = withStructuredSink(
        partial(["typecheck"], "Project verification failed: typecheck.")
      );

      applyBootstrapAndVerifySignals(ctx);

      expect(loopCtx.activeRecoveryMode?.kind).toBe("verification_blocked");
      expect(loopCtx.activeRecoveryMode?.summary).toBe("Verification failed: typecheck.");
      expect(addStructuredControl).toHaveBeenCalledWith(
        "verification-partial",
        expect.objectContaining({ kind: "recovery-mode" })
      );
    });
  });
});
