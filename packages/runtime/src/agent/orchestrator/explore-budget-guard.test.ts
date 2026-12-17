import { renderRunControlState } from "./run-controls-render.js";
import { describe, expect, it, vi } from "vitest";
import { LoopTurnContext } from "./loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { exploreBudgetLimit } from "./explore-budget-policy.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import { buildModifiedReadRecoveryMode } from "./recovery-mode.js";
import {
  isPrescribedRecoveryRemedyExploreBatch,
  settleExploreBudgetAfterRefusals
} from "./tool-call-pre-guards-explore-budget.js";

function readCall(
  id: string,
  path: string,
  window?: { offset?: number; limit?: number }
): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_read",
      arguments: JSON.stringify({ path, i: "explore", ...window })
    }
  };
}

/** Explore-only text search. */
function searchCall(id: string, query: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_search",
      arguments: JSON.stringify({ query })
    }
  };
}

function shellCall(id: string, command: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "shell_exec",
      arguments: JSON.stringify({ command })
    }
  };
}

function makeSink(): ToolGuardSink & { systemMessages: string[] } {
  const systemMessages: string[] = [];
  return {
    systemMessages,
    addToolMessage: vi.fn(),
    addSystemMessage: (content) => systemMessages.push(content),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addStructuredControl: (_key, state) =>
      systemMessages.push(renderRunControlState(state, "verbose")),
    recordTurnFailed: vi.fn()
  };
}

describe("explore_budget pre-guard (all roles)", () => {
  it("exempts only the active recovery's prescribed explore remedy (H19)", () => {
    const subject = "src/page.html";
    const verifyMode = buildVerifyThrashRecoveryMode({ htmlPath: subject });
    expect(isPrescribedRecoveryRemedyExploreBatch(verifyMode, [readCall("read", subject)], 0)).toBe(
      true
    );
    expect(
      isPrescribedRecoveryRemedyExploreBatch(
        verifyMode,
        [readCall("unrelated-read", "src/other.html")],
        0
      )
    ).toBe(false);

    const discoveryMode = buildDiscoveryCraftRecoveryMode("$NODE", ["search_project_knowledge"]);
    const highRungCall: ProviderToolCall = {
      id: "locate",
      type: "function",
      function: {
        name: "search_project_knowledge",
        arguments: JSON.stringify({ query: "workspace write path" })
      }
    };
    expect(isPrescribedRecoveryRemedyExploreBatch(discoveryMode, [highRungCall], 0)).toBe(true);

    const navigateMode = buildDiscoveryCraftRecoveryMode("$NODE", ["workspace_navigate"]);
    const unresolvedNavigate: ProviderToolCall = {
      id: "navigate",
      type: "function",
      function: { name: "workspace_navigate", arguments: JSON.stringify({ query: "write path" }) }
    };
    expect(isPrescribedRecoveryRemedyExploreBatch(navigateMode, [unresolvedNavigate], 0)).toBe(
      false
    );

    const modifiedReadMode = buildModifiedReadRecoveryMode([subject], "replace");
    expect(
      isPrescribedRecoveryRemedyExploreBatch(
        modifiedReadMode,
        [readCall("not-the-remedy", subject)],
        0
      )
    ).toBe(false);
  });

  it("does not spend or replace verify-thrash recovery while its subject is read", async () => {
    const loopCtx = new LoopTurnContext();
    const subject = "src/page.html";
    loopCtx.explore.setTurns(exploreBudgetLimit());
    loopCtx.armRecoveryMode(buildVerifyThrashRecoveryMode({ htmlPath: subject }));
    const sink = makeSink();

    await filterRegularToolCalls({
      regularCalls: [readCall("prescribed-read", subject)],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(loopCtx.explore.turns).toBe(exploreBudgetLimit());
    expect(loopCtx.activeRecoveryMode?.kind).toBe("verify_thrash");
    expect(sink.systemMessages.some((message) => message.includes("discovery_stall"))).toBe(false);
  });

  it("does not steer while each turn reads a new file or a new line window", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit() + 3; i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`r${i}`, `src/file-${i}.ts`, { offset: 1, limit: 40 })],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
    expect(loopCtx.explore.turns).toBeLessThanOrEqual(1);
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
      false
    );

    const paging = new LoopTurnContext();
    const pagingSink = makeSink();
    for (let i = 0; i < exploreBudgetLimit() + 3; i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`p${i}`, "src/large.ts", { offset: i * 40 + 1, limit: 40 })],
        spawnCallCount: 0,
        role: "main",
        loopCtx: paging,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink: pagingSink
      });
    }
    expect(paging.explore.turns).toBeLessThanOrEqual(1);
    expect(
      pagingSink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))
    ).toBe(false);
  });

  it("steers when the same line window is read again without a new segment", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`r${i}`, "src/large.ts", { offset: 1, limit: 40 })],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
    await filterRegularToolCalls({
      regularCalls: [readCall("again", "src/large.ts", { offset: 1, limit: 40 })],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
      true
    );
  });

  it("steers consecutive explore-only turns for coder without hard-blocking the batch", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      const result = await filterRegularToolCalls({
        regularCalls: [searchCall(`r${i}`, "needle")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
      expect(result.shouldContinueLoop).toBe(false);
      expect(result.regularCalls).toHaveLength(1);
    }

    const steered = await filterRegularToolCalls({
      regularCalls: [searchCall("r-steer", "another")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    // Budget exhausted → RecoveryMode + steer; calls still execute (governor demotion).
    expect(steered.shouldContinueLoop).toBe(false);
    expect(steered.regularCalls).toHaveLength(1);
    expect(sink.recordTurnFailed).not.toHaveBeenCalled();
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
      true
    );
    expect(
      sink.systemMessages.some((m) => m.includes("open-ended read / search / list loops"))
    ).toBe(true);
  });

  it("resets explore streak when each turn widens search subjects (L4 progress)", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit() + 2; i++) {
      await filterRegularToolCalls({
        regularCalls: [searchCall(`r${i}`, `needle-${i}`)],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
      expect(loopCtx.explore.turns).toBeLessThanOrEqual(1);
      expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
        false
      );
    }
  });

  it("emits explore→act thinking demotion once the streak crosses the threshold", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [searchCall(`r${i}`, "needle")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }

    const demoteMsgs = sink.systemMessages.filter((m) => m.includes("EXPLORE → ACT"));
    expect(demoteMsgs).toHaveLength(1);
    expect(demoteMsgs[0]).not.toContain("/no_think");
  });

  it("does not emit explore→act while each turn reads a new file or line window", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    await filterRegularToolCalls({
      regularCalls: [readCall("r0", "src/a.ts", { offset: 1, limit: 80 })],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    await filterRegularToolCalls({
      regularCalls: [readCall("r1", "src/a.ts", { offset: 81, limit: 80 })],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    await filterRegularToolCalls({
      regularCalls: [readCall("r2", "src/b.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(loopCtx.explore.turns).toBe(1);
    expect(sink.systemMessages.some((m) => m.includes("EXPLORE → ACT"))).toBe(false);
  });

  it("emits explore→act only after re-reading the same file and line window", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    const sameWindow = { offset: 1, limit: 40 };

    await filterRegularToolCalls({
      regularCalls: [readCall("r0", "src/a.ts", sameWindow)],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(sink.systemMessages.some((m) => m.includes("EXPLORE → ACT"))).toBe(false);

    await filterRegularToolCalls({
      regularCalls: [readCall("r1", "src/a.ts", sameWindow)],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(loopCtx.explore.turns).toBe(2);
    expect(sink.systemMessages.filter((m) => m.includes("EXPLORE → ACT"))).toHaveLength(1);
  });

  it("resets the budget after a write turn", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [searchCall(`r${i}`, "a")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
    expect(loopCtx.explore.turns).toBe(exploreBudgetLimit());

    await filterRegularToolCalls({
      regularCalls: [
        {
          id: "w",
          type: "function",
          function: {
            name: "workspace_replace",
            arguments: JSON.stringify({ path: "x.js", old_string: "a", new_string: "b" })
          }
        }
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(loopCtx.explore.turns).toBe(0);
  });

  it("steers read+tsc no-mutate spirals without hard-blocking the batch", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      const result = await filterRegularToolCalls({
        regularCalls: [readCall(`r${i}`, "file.ts"), shellCall(`s${i}`, "npx tsc --noEmit")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
      expect(result.shouldContinueLoop).toBe(false);
      expect(result.regularCalls).toHaveLength(2);
      expect(loopCtx.explore.turns).toBe(0);
    }

    const steered = await filterRegularToolCalls({
      regularCalls: [readCall("r-block", "x.ts"), shellCall("s-block", "find src -type f")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(steered.shouldContinueLoop).toBe(false);
    expect(steered.regularCalls).toHaveLength(2);
    expect(sink.recordTurnFailed).not.toHaveBeenCalled();
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: no_mutate]"))).toBe(false);
  });

  it("D11: greenfield pre-bootstrap keeps greenfield_bootstrap dominant over no_mutate", async () => {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), occupancy: "empty", greenfield: true }
    });
    loopCtx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: true
    });
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`r${i}`, "file.ts"), shellCall(`s${i}`, "npx tsc --noEmit")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }

    await filterRegularToolCalls({
      regularCalls: [readCall("r-block", "x.ts"), shellCall("s-block", "find src -type f")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(loopCtx.activeRecoveryMode ?? null).toBeNull();
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: no_mutate]"))).toBe(false);
  });

  it("steers explore under enforce+policyEngine (no hard-block)", async () => {
    const { HarnessPolicyEngine } = await import("../policy/policy-engine.js");
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    const policyEngine = new HarnessPolicyEngine();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [searchCall(`r${i}`, "needle")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine,
        sink
      });
    }

    const steered = await filterRegularToolCalls({
      regularCalls: [searchCall("r-block", "another")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine,
      sink
    });
    expect(steered.shouldContinueLoop).toBe(false);
    expect(steered.regularCalls).toHaveLength(1);
    expect(sink.recordTurnFailed).not.toHaveBeenCalled();
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
      true
    );
  });
});

describe("explore_budget steer-only admission and denial accounting", () => {
  /** Drive the streak to exactly the point where the next explore batch blocks. */
  async function exhaustBudget(loopCtx: LoopTurnContext, sink: ToolGuardSink) {
    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [searchCall(`warm${i}`, "needle")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
  }

  it("does not raise the budget on steered retries after exhaustion", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    await exhaustBudget(loopCtx, sink);
    // A blind read after exhaustion: counter must freeze (steer, not climb).
    const before = loopCtx.explore.turns;
    for (let i = 0; i < 4; i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`blocked${i}`, "src/middleware.ts")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
    expect(loopCtx.explore.turns).toBe(before);
  });

  it("admits the full batch after explore exhaustion (steer) and still arms RecoveryMode", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    await exhaustBudget(loopCtx, sink);

    const result = await filterRegularToolCalls({
      regularCalls: [
        readCall("blind", "src/anything.ts"),
        {
          id: "graph",
          type: "function",
          function: {
            name: "codegraph_explore",
            arguments: JSON.stringify({ question: "how do pages render" })
          }
        }
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(result.regularCalls.map((c) => c.function.name)).toEqual([
      "workspace_read",
      "codegraph_explore"
    ]);
    expect(result.shouldContinueLoop).toBe(false);
    expect(sink.systemMessages.some((m) => m.includes("[RECOVERY MODE: discovery_stall]"))).toBe(
      true
    );
  });

  it("keeps admitting explore calls on every exhausted turn (never a block)", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    await exhaustBudget(loopCtx, sink);

    const graphCall = () => ({
      id: `g${Math.random()}`,
      type: "function" as const,
      function: { name: "codegraph_explore", arguments: JSON.stringify({ question: "q" }) }
    });

    const first = await filterRegularToolCalls({
      regularCalls: [graphCall()],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(first.regularCalls).toHaveLength(1);

    const second = await filterRegularToolCalls({
      regularCalls: [graphCall()],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });
    expect(second.regularCalls).toHaveLength(1);
    expect(second.shouldContinueLoop).toBe(false);
  });

  it("counts a shell file dump as explore so the budget cannot be re-spelled", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit(); i++) {
      await filterRegularToolCalls({
        regularCalls: [shellCall(`c${i}`, "cat src/same.ts")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }
    expect(loopCtx.explore.turns).toBe(exploreBudgetLimit());
  });
});

describe("archived tool output is budget-neutral (R1)", () => {
  const archiveRead = (id: string): ProviderToolCall =>
    readCall(id, ".mokun/tool-output/shell_exec-1234.txt");

  it("does not raise the explore streak when the model reads back what the harness truncated", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < exploreBudgetLimit() + 3; i++) {
      const result = await filterRegularToolCalls({
        regularCalls: [archiveRead(`a${i}`)],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
      expect(result.regularCalls).toHaveLength(1);
    }

    expect(loopCtx.explore.turns).toBe(0);
  });

  it("does not reset an existing explore streak either — the archive buys no budget", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    loopCtx.explore.setTurns(3);

    await filterRegularToolCalls({
      regularCalls: [archiveRead("a0")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(loopCtx.explore.turns).toBe(3);
  });

  it("does not charge the explore budget for post-bootstrap scaffold inventory reads", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    loopCtx.scaffold.establishedPaths.add("package.json");
    loopCtx.scaffold.establishedPaths.add("src/app/layout.tsx");
    loopCtx.explore.setTurns(4);

    for (let i = 0; i < 5; i++) {
      const result = await filterRegularToolCalls({
        regularCalls: [readCall(`s${i}`, i % 2 === 0 ? "package.json" : "src/app/layout.tsx")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
      expect(result.regularCalls).toHaveLength(1);
    }

    expect(loopCtx.explore.turns).toBe(4);
  });
});

describe("explore budget settles after execution refusals (B4)", () => {
  const shellCall: ProviderToolCall = {
    id: "shell-1",
    type: "function",
    function: { name: "shell_exec", arguments: '{"command":"rg TODO src"}' }
  };
  const REFUSAL = { harnessRefusal: true as const };

  it("credits the research-only turn back when the shell call was refused at execution", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    const run = (regularCalls: ProviderToolCall[]) =>
      filterRegularToolCalls({
        regularCalls,
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    // A standing streak the mixed batch resets: the same window re-read.
    for (let i = 0; i < 3; i++) await run([readCall(`seed-${i}`, "src/app.ts")]);
    const standing = loopCtx.explore.turns;
    expect(standing).toBeGreaterThan(1);

    await filterRegularToolCalls({
      regularCalls: [shellCall, readCall("read-1", "src/app.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    // Pre-guard saw the non-explore name and reset the streak…
    expect(loopCtx.explore.turns).toBe(0);
    expect(loopCtx.explore.streakBeforeReset).toMatchObject({ turns: standing });

    // …then execution refused the shell call: only research ran, so the
    // executed turn IS explore-only: the standing streak is restored and this
    // turn charged on top of it, not restarted from zero.
    settleExploreBudgetAfterRefusals(
      loopCtx,
      [shellCall, readCall("read-1", "src/app.ts")],
      [REFUSAL, {}]
    );
    expect(loopCtx.explore.turns).toBe(standing + 1);
    expect(loopCtx.explore.streakBeforeReset).toBeNull();
  });

  it("stays quiet without refusals, without the pending reset, or for acting survivors", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.stashStreakAndReset();
    // No refusal: the pre-guard's view of the batch stands.
    settleExploreBudgetAfterRefusals(loopCtx, [shellCall], [{}]);
    expect(loopCtx.explore.turns).toBe(0);
    expect(loopCtx.explore.streakBeforeReset).toBeNull();

    // Flag already consumed: a second settle never double-charges.
    settleExploreBudgetAfterRefusals(loopCtx, [shellCall], [REFUSAL]);
    expect(loopCtx.explore.turns).toBe(0);

    // Survivors that are not research-only keep the reset (the batch acted).
    loopCtx.explore.stashStreakAndReset();
    settleExploreBudgetAfterRefusals(
      loopCtx,
      [shellCall, { ...shellCall, id: "shell-2" }],
      [REFUSAL, {}]
    );
    expect(loopCtx.explore.turns).toBe(0);
    expect(loopCtx.explore.streakBeforeReset).toBeNull();
  });
});
