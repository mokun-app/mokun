import { describe, expect, it, vi } from "vitest";

import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { defaultTaskHarnessContext } from "../../greenfield-task-detection.js";
import {
  bookObservedToolWrites,
  collectAndAnnounceWrites
} from "./tool-call-post-effects-writes.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { renderRunControlState } from "../run-controls-render.js";
import { resolveSteeringForServingClass } from "../../policy/steering-render.js";
import type { RunControlState } from "../phases/run-control-types.js";
import {
  consecutiveMatchMissCount,
  MAX_CONSECUTIVE_MATCH_MISS,
  recordMatchMissFailure
} from "../edit-recovery-policy.js";

function replaceCall(id: string, path: string, oldString: string, newString: string) {
  return {
    id,
    type: "function" as const,
    function: {
      name: "workspace_replace",
      arguments: JSON.stringify({ path, old_string: oldString, new_string: newString })
    }
  };
}

/**
 * `requestLoopRecovery` mirrors the host: allowed while under the limit, denied
 * afterwards — that denial is what escalates churn to the terminal report.
 */
function makeCtx(loopCtx: LoopTurnContext, recoveryLimit: number) {
  const systemMessages: string[] = [];
  const recoveryRequests: Array<Record<string, unknown>> = [];
  let attempt = 0;
  const ctx = {
    loopCtx,
    workspaceRoot: "/tmp",
    preferredEditFormat: "replace",
    isCodeMode: true,
    requestLoopRecovery: (request: Record<string, unknown>) => {
      recoveryRequests.push(request);
      attempt += 1;
      return { allowed: attempt <= recoveryLimit, attempt };
    },
    sink: {
      addSystemMessage: (content: string) => systemMessages.push(content),
      addStructuredControl: (_key: string, state: RunControlState) =>
        systemMessages.push(
          renderRunControlState(
            state,
            resolveSteeringForServingClass(loopCtx.taskHarness.servingClass)
          )
        )
    },
    regularCalls: [] as ReturnType<typeof replaceCall>[],
    results: [] as Array<{ id: string; name: string; content: string }>
  } as unknown as PostEffectContext;
  return { ctx, systemMessages, recoveryRequests };
}

async function runBatch(
  ctx: PostEffectContext,
  calls: ReturnType<typeof replaceCall>[],
  refused: readonly string[] = []
): Promise<void> {
  const mutable = ctx as unknown as {
    regularCalls: typeof calls;
    results: Array<{ id: string; name: string; content: string; harnessRefusal?: boolean }>;
  };
  mutable.regularCalls = calls;
  mutable.results = calls.map((c) => ({
    id: c.id,
    name: c.function.name,
    content: '{"success":true}',
    ...(refused.includes(c.id) ? { harnessRefusal: true } : {})
  }));
  bookObservedToolWrites(ctx);
  collectAndAnnounceWrites(ctx);
}

function shellCall(id: string, command: string) {
  return {
    id,
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
  };
}

describe("write-churn recovery wiring", () => {
  it("does not call break, run the tests, restore a revert", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "src/util.rs", "if found", "if false && found")]);
    await runBatch(ctx, [shellCall("2", "cargo test")]);
    await runBatch(ctx, [replaceCall("3", "src/util.rs", "if false && found", "if found")]);

    expect(systemMessages.join("\n")).not.toContain("RECOVERY MODE");
  });

  it("still catches A to B to A when only reads sit between", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "src/util.rs", "if found", "if false && found")]);
    await runBatch(ctx, [
      { ...shellCall("2", ""), function: { name: "workspace_read", arguments: '{"path":"a"}' } }
    ]);
    await runBatch(ctx, [replaceCall("3", "src/util.rs", "if false && found", "if found")]);

    expect(systemMessages.join("\n")).toContain("RECOVERY MODE");
  });

  it("counts the run when it shares a batch with the restore, in model order", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [shellCall("2", "npm test"), replaceCall("3", "a.ts", "b", "a")]);

    expect(systemMessages.join("\n")).not.toContain("RECOVERY MODE");
  });

  it("does not count a refused test run as an observation", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [shellCall("2", "npm test")], ["2"]);
    await runBatch(ctx, [replaceCall("3", "a.ts", "b", "a")]);

    expect(systemMessages.join("\n")).toContain("RECOVERY MODE");
  });

  it("books the calls after a revert in the same batch", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, recoveryRequests } = makeCtx(loopCtx, 5);

    await runBatch(ctx, [replaceCall("1", "y.ts", "a", "b")]);
    await runBatch(ctx, [
      replaceCall("2", "x.ts", "c", "d"),
      replaceCall("3", "x.ts", "d", "c"),
      shellCall("4", "npm test")
    ]);
    expect(recoveryRequests).toHaveLength(1);
    await runBatch(ctx, [replaceCall("5", "y.ts", "b", "a")]);

    expect(recoveryRequests).toHaveLength(1);
  });

  it("does not say anything failed", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);
    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [replaceCall("2", "a.ts", "b", "a")]);
    expect(systemMessages.join("\n")).not.toMatch(/failure|failing|failed/i);
  });

  it("asks for a different strategy on the first revert", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "src/styles/globals.css", "@theme {", "@source x;")]);
    await runBatch(ctx, [replaceCall("2", "src/styles/globals.css", "@source x;", "@theme {")]);

    const joined = systemMessages.join("\n");
    expect(joined).toContain("[RECOVERY MODE: tool_cycle]");
    expect(joined).toContain("globals.css");
    expect(joined).toContain("re-applying a change you already reverted");
  });

  it("books churn on its own budget, never on loop_global", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, recoveryRequests } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [replaceCall("2", "a.ts", "b", "a")]);

    expect(recoveryRequests).toHaveLength(1);
    const request = recoveryRequests[0]!;
    expect(request.budgetKey).toBe("write_churn");
    expect(request.causeCode).toBe("write_churn");
    expect(typeof request.limit).toBe("number");
    expect(request.limit as number).toBeGreaterThan(0);
  });

  it("steers once and never ends the run on later reverts", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [replaceCall("2", "a.ts", "b", "a")]);
    await runBatch(ctx, [replaceCall("3", "b.ts", "x", "y")]);
    await runBatch(ctx, [replaceCall("4", "b.ts", "y", "x")]);

    const steers = systemMessages.filter((m) => m.includes("[RECOVERY MODE"));
    expect(steers).toHaveLength(1);
    const joined = systemMessages.join("\n");
    expect(joined).not.toContain("answer_from_reasoning");
    expect(joined).not.toContain("the work stays unfinished");
    expect(loopCtx.activeRecoveryMode?.requiredNextAction).not.toBe("answer_from_reasoning");
  });

  it("stays silent while writes are converging", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);

    for (let i = 0; i < 12; i++) {
      await runBatch(ctx, [replaceCall(String(i), "src/f.ts", `v${i}`, `v${i + 1}`)]);
    }

    expect(systemMessages.join("\n")).not.toContain("RECOVERY MODE");
  });

  it("does not treat a 0-diff replace as churn or recovery-clear", async () => {
    const loopCtx = new LoopTurnContext();
    recordMatchMissFailure(loopCtx.editRecovery, "index.html", {
      nextAction: "targeted_workspace_read"
    });
    recordMatchMissFailure(loopCtx.editRecovery, "index.html", {
      nextAction: "targeted_workspace_read"
    });
    expect(consecutiveMatchMissCount(loopCtx.editRecovery, "index.html")).toBeGreaterThanOrEqual(
      MAX_CONSECUTIVE_MATCH_MISS
    );

    const { ctx, systemMessages } = makeCtx(loopCtx, 1);
    const calls = [replaceCall("1", "index.html", "x", "y")];
    const mutable = ctx as unknown as {
      regularCalls: typeof calls;
      results: Array<{ id: string; name: string; content: string }>;
    };
    mutable.regularCalls = calls;
    mutable.results = [
      {
        id: "1",
        name: "workspace_replace",
        content: JSON.stringify({
          success: true,
          path: "index.html",
          additions: 0,
          deletions: 0
        })
      }
    ];
    bookObservedToolWrites(ctx);
    const summary = collectAndAnnounceWrites(ctx);

    expect(summary).toBeNull();
    expect(consecutiveMatchMissCount(loopCtx.editRecovery, "index.html")).toBeGreaterThanOrEqual(
      MAX_CONSECUTIVE_MATCH_MISS
    );
    expect(systemMessages.join("\n")).not.toContain("RECOVERY MODE");
    expect(mutable.results[0]?.content).toContain("noop_replace");
    expect(mutable.results[0]?.content).toContain("change_replacement_values");
  });

  it("does not fire on failed writes", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx, 1);
    const calls = [replaceCall("1", "a.ts", "a", "b")];
    const mutable = ctx as unknown as {
      regularCalls: typeof calls;
      results: Array<{ id: string; name: string; content: string }>;
    };
    mutable.regularCalls = calls;
    mutable.results = [
      { id: "1", name: "workspace_replace", content: "Error: old_string not found" }
    ];
    bookObservedToolWrites(ctx);
    collectAndAnnounceWrites(ctx);

    expect(systemMessages.join("\n")).not.toContain("RECOVERY MODE");
  });

  it("prefers structured controls when the sink offers them", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx, 1);
    const addStructuredControl = vi.fn();
    (ctx.sink as unknown as { addStructuredControl: unknown }).addStructuredControl =
      addStructuredControl;

    await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
    await runBatch(ctx, [replaceCall("2", "a.ts", "b", "a")]);

    expect(addStructuredControl).toHaveBeenCalledWith(
      "write-churn",
      expect.objectContaining({ kind: "recovery-mode" }),
      expect.objectContaining({ oneShot: true })
    );
  });

  it("sizes the legacy text note by the serving class, not a fixed default", async () => {
    const churnNote = async (servingClass: "local_fragile" | "hosted") => {
      const loopCtx = new LoopTurnContext({
        taskHarness: { ...defaultTaskHarnessContext(), servingClass }
      });
      const { ctx, systemMessages } = makeCtx(loopCtx, 1);
      await runBatch(ctx, [replaceCall("1", "a.ts", "a", "b")]);
      await runBatch(ctx, [replaceCall("2", "a.ts", "b", "a")]);
      return systemMessages.join("\n");
    };

    const fragile = await churnNote("local_fragile");
    const hosted = await churnNote("hosted");

    expect(fragile).toContain("re-applying a change you already reverted");
    expect(hosted).toContain("[RECOVERY MODE: tool_cycle]");
    expect(hosted).not.toContain("re-applying a change you already reverted");
    expect(hosted.length).toBeLessThan(fragile.length);
  });
});
