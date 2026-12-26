import { describe, expect, it, vi } from "vitest";

import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { buildWriteRecoveryMode } from "../../policy/recovery/recovery-mode-edit-builders.js";
import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import {
  applyBootstrapAndVerifySignals,
  applyToolchainInstallSignals
} from "./tool-call-post-effects-signals.js";
import { armingStructuredControl } from "../run-control-test-support.js";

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

describe("applyBootstrapAndVerifySignals bootstrap", () => {
  it("reads every bootstrap result of the batch, not just the first", () => {
    const { ctx, loopCtx } = makeContext("{}", buildWriteRecoveryMode("src/app.ts"));
    (ctx as { results: unknown[] }).results = [
      { id: "b1", name: "workspace_bootstrap_stack", content: "Error: stack unknown" },
      { id: "b2", name: "workspace_bootstrap_stack", content: "OK: bootstrapped." }
    ];

    applyBootstrapAndVerifySignals(ctx);

    expect(loopCtx.scaffold.scaffoldEstablished).toBe(true);
  });
});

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
      (made.ctx.sink as unknown as Record<string, unknown>)["addStructuredControl"] = vi.fn(
        armingStructuredControl(made.loopCtx, addStructuredControl)
      );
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

    it("lets the last verify of a batch decide: a failure after a pass still arms", () => {
      const { ctx, loopCtx, addStructuredControl } = withStructuredSink(
        JSON.stringify({ success: true, summary: "all checks passed" })
      );
      (ctx as { results: unknown[] }).results.push({
        id: "verify-2",
        name: "workspace_verify_project",
        content: partial(["typecheck"], "Project verification failed: typecheck.")
      });

      applyBootstrapAndVerifySignals(ctx);

      expect(loopCtx.activeRecoveryMode?.kind).toBe("verification_blocked");
      expect(addStructuredControl).toHaveBeenCalledTimes(1);
    });

    it("retires the partial voice a pass later in the same batch supersedes", () => {
      const { ctx, loopCtx, retireRunControl, addStructuredControl } = withStructuredSink(
        partial(["typecheck"], "Project verification failed: typecheck.")
      );
      (ctx as { results: unknown[] }).results.push({
        id: "verify-2",
        name: "workspace_verify_project",
        content: JSON.stringify({ success: true, summary: "all checks passed" })
      });

      applyBootstrapAndVerifySignals(ctx);

      expect(addStructuredControl).toHaveBeenCalledTimes(1);
      expect(retireRunControl).toHaveBeenCalledWith("verification-partial");
      expect(loopCtx.activeRecoveryMode).toBeNull();
    });
  });
});

describe("applyToolchainInstallSignals", () => {
  type Row = {
    content: string;
    programResult?: true;
    programFailed?: true;
  };
  const call = (name: string, args: object) => ({
    id: "c1",
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  });
  async function installBooked(tool: string, args: object, row: Row): Promise<boolean> {
    const loopCtx = new LoopTurnContext();
    await applyToolchainInstallSignals({
      loopCtx,
      workspaceRoot: "/tmp/no-such-workspace",
      regularCalls: [call(tool, args)],
      results: [{ id: "c1", name: tool, ...row }]
    } as unknown as PostEffectContext);
    return loopCtx.scaffold.sessionSuccessfulToolchainInstall;
  }
  const install = { command: "npm install" };
  const view = (status: string, exit_code: number | null) =>
    JSON.stringify({
      success: true,
      task_id: "shell_1",
      command: "npm install",
      status,
      exit_code
    });

  it("books an install that ran to exit 0, plain or with a program report", async () => {
    expect(await installBooked("shell_exec", install, { content: "added 3 packages" })).toBe(false);
    expect(
      await installBooked("shell_exec", install, {
        content: "added 3 packages",
        programResult: true
      })
    ).toBe(true);
  });

  it("does not book a failed install", async () => {
    expect(
      await installBooked("shell_exec", install, {
        content: "added 3 packages",
        programResult: true,
        programFailed: true
      })
    ).toBe(false);
  });

  it("does not book a background start or an auto-backgrounded exec", async () => {
    expect(await installBooked("shell_start", install, { content: view("running", null) })).toBe(
      false
    );
    expect(
      await installBooked("shell_exec", install, {
        content: JSON.stringify({
          success: true,
          backgrounded: true,
          ...JSON.parse(view("running", null))
        })
      })
    ).toBe(false);
  });

  it("books the background install when its task is read with exit 0", async () => {
    const wait = { action: "wait", task_id: "shell_1" };
    expect(await installBooked("shell_task", wait, { content: view("running", null) })).toBe(false);
    expect(await installBooked("shell_task", wait, { content: view("failed", 1) })).toBe(false);
    expect(await installBooked("shell_task", wait, { content: view("completed", 0) })).toBe(true);
  });
});
