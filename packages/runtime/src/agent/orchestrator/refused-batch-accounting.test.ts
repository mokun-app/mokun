/**
 * Class B — refused batches must not charge failure / research counters.
 */
import { formatMcpCircuitOpenError } from "../../mcp/mcp-result.js";
import { describe, expect, it, vi } from "vitest";
import { applyFailureLoopRecovery } from "./tool-call/tool-call-post-effects-loop-failure.js";
import { LoopGuard } from "./loop-guards.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";
import { prepareToolCallThroughAirlock, refuseThroughAirlock } from "../airlock/tool-airlock.js";
import { type PostEffectContext } from "./tool-call/tool-call-post-effects-context.js";
import type { ToolResultProvenance } from "../provenance/types.js";
import { RecoveryEngine, type RecoveryCeiling } from "../turn/run/recovery-engine.js";
import { batchMadeWorkspaceProgress } from "./tool-progress-classes.js";
import { resolveHarnessBudgetLimit } from "../policy/harness-strictness.js";
import { isHarnessStopText } from "../../display-catalog/harness-stop.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

const FAILING_BATCHES_ABSOLUTE_KEY = RECOVERY_BUDGETS.failingBatches.ceiling.budgetKey;
const FAILING_BATCHES_TOTAL_KEY = RECOVERY_BUDGETS.failingBatches.budgetKey;
const REFUSED_BATCH_BUDGET_KEY = RECOVERY_BUDGETS.refusedBatch.budgetKey;
const REFUSED_BATCH_LIMIT = RECOVERY_BUDGETS.refusedBatch.limit;

const REFUSAL = "[BLOCKED: Workspace file search via shell] Use workspace tools.";

function makeCall(name: string, id = name) {
  return {
    id,
    type: "function" as const,
    function: { name, arguments: "{}" }
  };
}

function provenance(toolName: string): ToolResultProvenance {
  return {
    toolName,
    provenanceClass: "neutral_conduit",
    urls: [],
    domains: [],
    shingleHashes: new Uint32Array(0)
  };
}

function result(id: string, name: string, content: string, refused = false) {
  // The executor stamps the refusals it wrote; a tool's own text is never read.
  return {
    id,
    name,
    content,
    provenance: provenance(name),
    ...(content === REFUSAL || refused ? { harnessRefusal: true as const } : {})
  };
}

/** Mirrors the host: one real engine, keyed budgets, default loop_global limit 3. */
function engineBackedRecovery(engine = new RecoveryEngine()) {
  return vi.fn(
    (input: {
      subject: string;
      cause: string;
      remedy: string;
      budgetKey?: string;
      causeCode?: string;
      limit?: number;
      ceiling?: RecoveryCeiling;
    }) =>
      engine.attempt(
        {
          kind: "loop_recovery",
          subject: input.subject,
          causeCode: input.causeCode ?? "consecutive_tool_failures",
          budgetKey: input.budgetKey ?? "loop_global",
          cause: input.cause,
          remedy: input.remedy,
          scope: "submit",
          scopeId: "submit-1"
        },
        input.limit ?? 3,
        input.ceiling
      )
  );
}

function baseCtx(overrides: Partial<PostEffectContext> = {}): PostEffectContext {
  const loopCtx = new LoopTurnContext();
  const loopGuard = new LoopGuard();
  return {
    regularCalls: [makeCall("shell_exec")],
    results: [result("shell_exec", "shell_exec", REFUSAL)],
    role: "main",
    loopCtx,
    loopGuard,
    isCodeMode: true,
    preferredEditFormat: "replace",
    requestLoopRecovery: vi.fn(() => ({
      allowed: true,
      attempt: 1,
      limit: 3
    })),
    runLoopRecovery: vi.fn(async () => "try something else"),
    sink: {
      addSystemMessage: vi.fn(),
      addStructuredControl: vi.fn()
    },
    ...overrides
  } as unknown as PostEffectContext;
}

describe("refused-batch accounting (M8 / L21)", () => {
  it("does not advance consecutiveToolFailures on three fully-refused batches (M8)", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    for (let i = 0; i < 3; i++) {
      const action = await applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall("shell_exec", `shell-${i}`)],
          results: [result(`shell-${i}`, "shell_exec", REFUSAL)]
        })
      );
      // Non-progress: spends the shared refused-batch budget instead of
      // continuing as if work had happened.
      expect(action).toMatchObject({
        kind: "retry",
        event: { budgetKey: REFUSED_BATCH_BUDGET_KEY, allowed: true, attempt: i + 1 }
      });
    }
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
  });

  it("refusals neither charge nor reset the failure streak (alternating fail/refuse escalates)", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const run = (id: string, content: string) =>
      applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall("shell_exec", id)],
          results: [result(id, "shell_exec", content)]
        })
      );
    await run("f1", "Error: boom");
    await run("r1", REFUSAL);
    expect(loopGuard.getConsecutiveFailures()).toBe(1);
    await run("f2", "Error: boom");
    await run("r2", REFUSAL);
    expect(loopGuard.getConsecutiveFailures()).toBe(2);
  });

  it("ends as a blocked soft-stop once the refused-batch budget is spent", async () => {
    const requestLoopRecovery = engineBackedRecovery();
    let action: Awaited<ReturnType<typeof applyFailureLoopRecovery>> = "none";
    for (let i = 0; i <= REFUSED_BATCH_LIMIT; i++) {
      action = await applyFailureLoopRecovery(baseCtx({ requestLoopRecovery }));
    }
    expect(action).toMatchObject({ kind: "stop", reason: "refused_batches_exhausted" });
    if (typeof action === "object" && action.kind === "stop") {
      expect(isHarnessStopText(action.stopText)).toBe(true);
    }
  });

  it("ends an exhausted loop_global budget as a stop action, never a throw (both regimes)", async () => {
    for (const servingClass of ["local_fragile", "hosted"] as const) {
      const loopGuard = new LoopGuard();
      const requestLoopRecovery = engineBackedRecovery();
      const loopCtx = new LoopTurnContext({
        taskHarness: { ...defaultTaskHarnessContext(), servingClass }
      });
      let action: Awaited<ReturnType<typeof applyFailureLoopRecovery>> = "none";
      for (let i = 0; i < 30 && !(typeof action === "object" && action.kind === "stop"); i++) {
        action = await applyFailureLoopRecovery(
          baseCtx({
            loopCtx,
            loopGuard,
            requestLoopRecovery,
            regularCalls: [makeCall("shell_exec", `fail-${i}`)],
            results: [result(`fail-${i}`, "shell_exec", "Error: boom")]
          })
        );
      }
      expect(action).toMatchObject({ kind: "stop", reason: "tool_failures_exhausted" });
      if (typeof action === "object" && action.kind === "stop") {
        expect(isHarnessStopText(action.stopText)).toBe(true);
      }
    }
  });

  it("bounds dead-MCP notices; afterwards the batch charges the ordinary failure streak", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const run = (id: string, server = "jira") =>
      applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall(`mcp_${server}_search`, id)],
          results: [
            result(
              id,
              `mcp_${server}_search`,
              formatMcpCircuitOpenError(server, `mcp_${server}_search`)
            )
          ]
        })
      );
    await expect(run("m1")).resolves.toMatchObject({
      kind: "retry",
      event: { budgetKey: "mcp_infrastructure_down:jira" }
    });
    await expect(run("m2")).resolves.toMatchObject({ kind: "retry" });
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
    await run("m3");
    expect(loopGuard.getConsecutiveFailures()).toBe(1);
    // A different server going down later still gets its own notice.
    await expect(run("g1", "github")).resolves.toMatchObject({
      kind: "retry",
      event: { budgetKey: "mcp_infrastructure_down:github" }
    });
  });

  it("still charges consecutiveToolFailures on genuine tool errors", async () => {
    const loopGuard = new LoopGuard();
    await applyFailureLoopRecovery(
      baseCtx({
        loopGuard,
        results: [result("shell_exec", "shell_exec", "Error: boom")]
      })
    );
    expect(loopGuard.getConsecutiveFailures()).toBe(1);
  });
});

describe("a program that ran is not a failing batch", () => {
  const program = (id: string, content: string) => ({
    ...result(id, "shell_exec", content),
    programResult: true as const
  });
  const batch = (
    loopGuard: LoopGuard,
    requestLoopRecovery: PostEffectContext["requestLoopRecovery"],
    ids: string[],
    content: string,
    ran: boolean
  ) =>
    applyFailureLoopRecovery(
      baseCtx({
        loopGuard,
        requestLoopRecovery,
        regularCalls: ids.map((id) => makeCall("shell_exec", id)),
        results: ids.map((id) => (ran ? program(id, content) : result(id, "shell_exec", content)))
      })
    );

  it("two shell results with exit 1 arm nothing and spend no ceiling", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    for (let i = 0; i < 6; i++) {
      const action = await batch(
        loopGuard,
        requestLoopRecovery,
        [`a${i}`, `b${i}`],
        "Error: command exited with code 1\nFAIL check.js",
        true
      );
      expect(action).toBe("none");
    }
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
    expect(requestLoopRecovery).not.toHaveBeenCalled();
  });

  it("a program result resets a running streak like any executed call", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    await batch(loopGuard, requestLoopRecovery, ["f1"], "Error: boom", false);
    expect(loopGuard.getConsecutiveFailures()).toBe(1);
    await batch(loopGuard, requestLoopRecovery, ["p1"], "Error: command exited with code 2", true);
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
  });

  it("a batch mixing a program result with an unexecuted call is not all-failed", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const action = await applyFailureLoopRecovery(
      baseCtx({
        loopGuard,
        requestLoopRecovery,
        regularCalls: [makeCall("shell_exec", "p"), makeCall("workspace_read", "t")],
        results: [
          program("p", "Error: command exited with code 1"),
          result("t", "workspace_read", "Error: boom")
        ]
      })
    );
    expect(action).toBe("none");
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
  });

  it("a program that prints an error line and exits 0 is a success for the streak", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    await batch(loopGuard, requestLoopRecovery, ["f1"], "Error: boom", false);
    await batch(loopGuard, requestLoopRecovery, ["p1"], "error: invalid input", true);
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
  });

  it("thrown handler errors escalate on the third batch", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const actions: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      actions.push(await batch(loopGuard, requestLoopRecovery, [`t${i}`], "Error: boom", false));
    }
    expect(actions[0]).toBe("none");
    expect(actions[1]).toBe("none");
    expect(actions[2]).toMatchObject({ kind: "retry" });
  });
});

describe("an unbroken run of failing programs is bounded by the failing-batches window", () => {
  const red = (id: string) => ({
    ...result(id, "shell_exec", "Error: command exited with code 1\nFAIL check.js"),
    programResult: true as const,
    programFailed: true as const
  });
  const green = (id: string) => ({
    ...result(id, "shell_exec", "all checks passed"),
    programResult: true as const
  });
  const setup = () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const loopCtx = new LoopTurnContext();
    const step = (id: string, row: ReturnType<typeof result>, name = "shell_exec") =>
      applyFailureLoopRecovery(
        baseCtx({
          loopCtx,
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall(name, id)],
          results: [row]
        })
      );
    return { loopGuard, requestLoopRecovery, step };
  };
  const WINDOW = resolveHarnessBudgetLimit({ kind: "failing_batches" });

  it("has the documented limits per serving class and goal", () => {
    const limit = (
      servingClass: "local_fragile" | "local_capable" | "hosted",
      goal: "change" | "investigate"
    ) => resolveHarnessBudgetLimit({ kind: "failing_batches", servingClass, goal });
    expect(limit("local_fragile", "change")).toBe(8);
    expect(limit("local_fragile", "investigate")).toBe(12);
    expect(limit("local_capable", "change")).toBe(13);
    expect(limit("local_capable", "investigate")).toBe(19);
    expect(limit("hosted", "change")).toBe(16);
    expect(limit("hosted", "investigate")).toBe(24);
  });

  it("arms nothing below the window, then requests recovery once on the window batch", async () => {
    expect(WINDOW).toBe(8);
    const { requestLoopRecovery, loopGuard, step } = setup();
    for (let i = 0; i < WINDOW - 1; i++) expect(await step(`r${i}`, red(`r${i}`))).toBe("none");
    expect(requestLoopRecovery).not.toHaveBeenCalled();
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
    await step("last", red("last"));
    expect(requestLoopRecovery).toHaveBeenCalledTimes(1);
    expect(requestLoopRecovery.mock.calls[0]![0]).toMatchObject({
      causeCode: "failing_batches_total",
      budgetKey: FAILING_BATCHES_TOTAL_KEY
    });
  });

  it("a success in between resets the run", async () => {
    const { requestLoopRecovery, step } = setup();
    for (let i = 0; i < WINDOW - 1; i++) await step(`r${i}`, red(`r${i}`));
    await step("read", result("read", "workspace_read", "file contents"), "workspace_read");
    for (let i = 0; i < WINDOW - 1; i++) await step(`s${i}`, red(`s${i}`));
    expect(requestLoopRecovery).not.toHaveBeenCalled();
    await step("ok", green("ok"));
    for (let i = 0; i < WINDOW - 1; i++) await step(`t${i}`, red(`t${i}`));
    expect(requestLoopRecovery).not.toHaveBeenCalled();
  });

  it("red test, edit, red test, edit never arms anything", async () => {
    const { requestLoopRecovery, loopGuard, step } = setup();
    for (let i = 0; i < 30; i++) {
      expect(await step(`red${i}`, red(`red${i}`))).toBe("none");
      expect(
        await step(
          `fix${i}`,
          result(`fix${i}`, "workspace_replace", '{"success":true}'),
          "workspace_replace"
        )
      ).toBe("none");
    }
    expect(requestLoopRecovery).not.toHaveBeenCalled();
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
  });

  it("from the window on it warns, escalates and ends through the existing stop", async () => {
    const { step } = setup();
    let action: Awaited<ReturnType<typeof applyFailureLoopRecovery>> = "none";
    let batches = 0;
    while (!(typeof action === "object" && action.kind === "stop") && batches < 60) {
      action = await step(`r${batches}`, red(`r${batches}`));
      batches++;
    }
    expect(action).toMatchObject({ kind: "stop", reason: "tool_failures_exhausted" });
    expect(batches).toBeGreaterThan(WINDOW);
    expect(batches).toBeLessThanOrEqual(WINDOW * 2 + 1);
  });

  it("keeps the early abort for calls that did not execute", async () => {
    const { loopGuard, step } = setup();
    expect(await step("a", result("a", "workspace_read", "Failed: boom"), "workspace_read")).toBe(
      "none"
    );
    expect(await step("b", result("b", "workspace_read", "Failed: boom"), "workspace_read")).toBe(
      "none"
    );
    expect(loopGuard.getConsecutiveFailures()).toBe(2);
  });
});

describe("submit-wide ceiling for failing batches (streak-reset loophole)", () => {
  it("stops on distributed failures even though every success resets the streak", async () => {
    const loopGuard = new LoopGuard();
    const requestLoopRecovery = engineBackedRecovery();
    const failing = (id: string) =>
      applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall("shell_exec", id)],
          results: [result(id, "shell_exec", "Error: boom")]
        })
      );
    const succeeding = (id: string) =>
      applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall("workspace_read", id)],
          results: [result(id, "workspace_read", "file contents")]
        })
      );

    let action: Awaited<ReturnType<typeof applyFailureLoopRecovery>> = "none";
    for (let i = 0; i < 12; i++) {
      action = await failing(`f${i}`);
      // The success below reset the streak every round — shouldAbort never fires.
      expect(loopGuard.getConsecutiveFailures()).toBeLessThanOrEqual(1);
      if (typeof action === "object" && action.kind === "stop") break;
      await succeeding(`s${i}`);
      expect(loopGuard.getConsecutiveFailures()).toBe(0);
    }
    expect(action).toMatchObject({ kind: "stop", reason: "tool_failures_exhausted" });
    if (typeof action === "object" && action.kind === "stop") {
      expect(isHarnessStopText(action.stopText)).toBe(true);
    }

    const ceilingCalls = requestLoopRecovery.mock.calls.filter(
      (call) => (call[0] as { budgetKey?: string }).budgetKey === FAILING_BATCHES_TOTAL_KEY
    );
    const defaultLoopGlobalCalls = requestLoopRecovery.mock.calls.filter(
      (call) => (call[0] as { budgetKey?: string }).budgetKey === undefined
    );
    expect(ceilingCalls.length).toBe(9);
    // The ceiling owns its key: the shared router budget is never touched here.
    expect(defaultLoopGlobalCalls).toHaveLength(0);
  });

  describe("refund on progress, absolute cap", () => {
    type Action = Awaited<ReturnType<typeof applyFailureLoopRecovery>>;
    const isStop = (action: Action): boolean =>
      typeof action === "object" && action.kind === "stop";

    /** One fail batch, then the batch the post-batch refund sees (`write` = what it ran). */
    async function runLoop(rounds: number, write: { name: string; content: string }) {
      const engine = new RecoveryEngine();
      const requestLoopRecovery = engineBackedRecovery(engine);
      const loopGuard = new LoopGuard();
      let failingBatches = 0;
      for (let i = 0; i < rounds; i++) {
        failingBatches++;
        const action = await applyFailureLoopRecovery(
          baseCtx({
            loopGuard,
            requestLoopRecovery,
            regularCalls: [makeCall("shell_exec", `red-${i}`)],
            results: [result(`red-${i}`, "shell_exec", "Error: 1 test failed")]
          })
        );
        if (isStop(action)) return { action, failingBatches, requestLoopRecovery };
        const calls = [makeCall(write.name, `fix-${i}`)];
        const results = [result(`fix-${i}`, write.name, write.content)];
        loopGuard.recordToolFailure(false);
        if (batchMadeWorkspaceProgress(calls, results)) {
          engine.resetBudget(FAILING_BATCHES_TOTAL_KEY, "submit", "submit-1");
        }
      }
      return { action: "none" as Action, failingBatches, requestLoopRecovery };
    }

    const windowLimit = resolveHarnessBudgetLimit({ kind: "failing_batches" });
    const absoluteLimit = resolveHarnessBudgetLimit({ kind: "failing_batches_total" });

    it("lets a red/fix/red loop with real edits run past the old window of 8", async () => {
      const rounds = windowLimit + 3;
      const { action, failingBatches } = await runLoop(rounds, {
        name: "workspace_replace",
        content: "replaced 1 occurrence"
      });
      expect(rounds).toBeGreaterThan(8);
      expect(isStop(action)).toBe(false);
      expect(failingBatches).toBe(rounds);
    });

    it("stops a fail / cheap-write / fail loop at the absolute cap, not never", async () => {
      const { action, failingBatches } = await runLoop(absoluteLimit * 3, {
        name: "workspace_append",
        content: "wrote 1 line"
      });
      expect(action).toMatchObject({ kind: "stop", reason: "tool_failures_exhausted" });
      if (typeof action === "object" && action.kind === "stop") {
        expect(isHarnessStopText(action.stopText)).toBe(true);
      }
      expect(failingBatches).toBe(absoluteLimit + 1);
    });

    it("scales the absolute cap with the window by serving class", () => {
      for (const servingClass of ["local_fragile", "local_capable", "hosted"] as const) {
        const window = resolveHarnessBudgetLimit({ kind: "failing_batches", servingClass });
        const cap = resolveHarnessBudgetLimit({ kind: "failing_batches_total", servingClass });
        expect(cap).toBe(window * 2);
      }
    });
  });
});

describe("a call the airlock rejected never ran", () => {
  const editsSchema = {
    type: "object",
    properties: {
      path: { type: "string" },
      edits: { type: "array", items: { type: "object" } }
    },
    required: ["path"]
  };

  /** The tool result the model gets when the airlock refuses a call with prose where an array belongs. */
  function airlockRejection(id: string) {
    const toolCall = {
      id,
      type: "function" as const,
      function: {
        name: "example_replace",
        arguments: JSON.stringify({ path: "notes.txt", edits: "replace alpha with beta" })
      }
    };
    const prepared = prepareToolCallThroughAirlock(toolCall, editsSchema, "enforce");
    const rejected = prepared.rejectedOutcome;
    if (rejected?.status !== "error") throw new Error("the fixture call must be rejected");
    const { error } = rejected;
    const { output } = refuseThroughAirlock(prepared, error, {
      rendering: "compact",
      deliverToModel: true
    });
    return result(id, "example_replace", output, true);
  }

  it("spends the refused-batch budget instead of charging the failing-batch counters", async () => {
    const engine = new RecoveryEngine();
    const requestLoopRecovery = engineBackedRecovery(engine);
    const loopGuard = new LoopGuard();
    for (let i = 0; i < 5; i++) {
      const action = await applyFailureLoopRecovery(
        baseCtx({
          loopGuard,
          requestLoopRecovery,
          regularCalls: [makeCall("example_replace", `bad-${i}`)],
          results: [airlockRejection(`bad-${i}`)]
        })
      );
      expect(action).toMatchObject({
        kind: "retry",
        event: { budgetKey: REFUSED_BATCH_BUDGET_KEY, attempt: i + 1 }
      });
    }
    expect(loopGuard.getConsecutiveFailures()).toBe(0);
    expect(engine.count(FAILING_BATCHES_TOTAL_KEY, "submit", "submit-1")).toBe(0);
    expect(engine.count(FAILING_BATCHES_ABSOLUTE_KEY, "submit", "submit-1")).toBe(0);
  });

  it("still charges a batch where a sibling call ran and failed", async () => {
    const engine = new RecoveryEngine();
    const loopGuard = new LoopGuard();
    await applyFailureLoopRecovery(
      baseCtx({
        loopGuard,
        requestLoopRecovery: engineBackedRecovery(engine),
        regularCalls: [makeCall("example_replace", "bad"), makeCall("shell_exec", "red")],
        results: [airlockRejection("bad"), result("red", "shell_exec", "Error: boom")]
      })
    );
    expect(loopGuard.getConsecutiveFailures()).toBe(1);
    expect(engine.count(FAILING_BATCHES_ABSOLUTE_KEY, "submit", "submit-1")).toBe(1);
  });
});
