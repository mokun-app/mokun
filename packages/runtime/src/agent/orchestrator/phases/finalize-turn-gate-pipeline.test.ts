import { describe, expect, it, vi } from "vitest";

import {
  defaultTaskHarnessContext,
  type TaskHarnessContext
} from "../../task-harness/task-harness-types.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { LoopSubmitFacts } from "../loop-turn/loop-turn-submit-facts.js";
import { FINAL_TURN_GATES } from "../final-turn-gates.js";
import { buildTextOnlyGateContext, runFinalTurnGates } from "./finalize-turn-gate-pipeline.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { hostStub } from "../host-stub-test-support.js";

const ANSWER =
  "The router resolves a route by walking the registered patterns in order and returning the first match. " +
  "Each pattern is compiled once, so lookups stay linear in the number of routes and never touch the disk.";

function gateContext(
  snapshot: Partial<TaskHarnessContext>,
  buildCtx: (facts: Partial<LoopSubmitFacts>) => LoopTurnContext = (facts) =>
    new LoopTurnContext(facts)
) {
  const taskHarness = { ...defaultTaskHarnessContext(), semanticViews: true, ...snapshot };
  const loopCtx = buildCtx({ taskHarness, runGoal: taskHarness.runGoal });
  const host = hostStub<OrchestratorHost>({
    responseMode: "code",
    loopGuard: { getConsecutiveTextOnlyTurns: () => 1 },
    registry: { has: () => false, all: () => [] },
    subAgentHandler: { pendingBackground: () => [] },
    workspaceRoot: "/nonexistent-workspace"
  });
  const tctx = {
    loopCtx,
    modelProfile: { preferredEditFormat: "replace" }
  } as unknown as TurnContext;
  const ctx = buildTextOnlyGateContext(host, tctx, { text: ANSWER, reasoningContent: "" }, [
    { role: "user", content: "how does the router resolve a route?" }
  ]);
  const fired = FINAL_TURN_GATES.map((gate) => ({ id: gate.id, action: gate.evaluate(ctx) }))
    .filter((entry) => entry.action)
    .map((entry) => `${entry.id}:${entry.action?.kind}`);
  return { ctx, fired };
}

describe("buildTextOnlyGateContext run goal evidence", () => {
  it("does not read the undecided default goal as an unexecuted change", () => {
    const { ctx, fired } = gateContext({ runGoal: "change", runGoalSource: "default" });
    expect(ctx.runGoal).toBeUndefined();
    expect(ctx.signals.unexecutedImplementation).toBe(false);
    expect(fired).not.toContain("text-only-no-action:recover_plan");
  });

  it("keeps a goal the act class decided", () => {
    const { ctx, fired } = gateContext({
      actClass: "until_done",
      runGoal: "change",
      runGoalSource: "act_class"
    });
    expect(ctx.runGoal).toBe("change");
    expect(ctx.signals.unexecutedImplementation).toBe(true);
    expect(fired).toContain("text-only-no-action:recover_plan");
  });

  it("ignores a goal decided without the semantic views", () => {
    const { ctx } = gateContext({
      semanticViews: false,
      runGoal: "change",
      runGoalSource: "act_class"
    });
    expect(ctx.runGoal).toBeUndefined();
  });

  it("keeps the model's request_run_goal override at full weight", () => {
    const { ctx, fired } = gateContext(
      { runGoal: "investigate", runGoalSource: "default" },
      (facts) => {
        const loopCtx = new LoopTurnContext(facts);
        loopCtx.applyRunGoalOverride("change");
        return loopCtx;
      }
    );
    expect(ctx.runGoal).toBe("change");
    expect(ctx.signals.unexecutedImplementation).toBe(true);
    expect(fired).toContain("text-only-no-action:recover_plan");
  });
});

describe("buildTextOnlyGateContext deliverable gate", () => {
  function chatGate(calls: Array<{ name: string; args: string }>) {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), deliverableFamily: "whiteboard" }
    });
    const host = hostStub<OrchestratorHost>({
      responseMode: "chat",
      loopGuard: { getConsecutiveTextOnlyTurns: () => 1 },
      registry: { has: () => false, all: () => [] },
      subAgentHandler: { pendingBackground: () => [] },
      workspaceRoot: "/nonexistent-workspace"
    });
    const tctx = {
      loopCtx,
      modelProfile: { preferredEditFormat: "replace" }
    } as unknown as TurnContext;
    const history = [
      {
        role: "user" as const,
        content: "Save the conventions in notes/rules.md as this project's standing instructions."
      },
      ...calls.flatMap((call, i) => [
        {
          role: "assistant" as const,
          content: "",
          tool_calls: [
            {
              id: `c${i}`,
              type: "function" as const,
              function: { name: call.name, arguments: call.args }
            }
          ]
        },
        { role: "tool" as const, tool_call_id: `c${i}`, content: '{"success":true}' }
      ])
    ];
    const ctx = buildTextOnlyGateContext(
      host,
      tctx,
      {
        text: "Done: the two conventions from notes/rules.md are now the standing instructions.",
        reasoningContent: ""
      },
      history
    );
    return FINAL_TURN_GATES.map((gate) => ({ id: gate.id, action: gate.evaluate(ctx) }))
      .filter((entry) => entry.action)
      .map((entry) => `${entry.id}:${entry.action?.kind}`);
  }

  it("delivers the report once a call that is not read-only acted on the request", () => {
    const fired = chatGate([
      { name: "workspace_read", args: '{"path":"notes/rules.md"}' },
      { name: "update_project_instructions", args: '{"instructions":"- Dates are ISO 8601."}' }
    ]);
    expect(fired).not.toContain("text-only-no-action:recover_plan");
  });

  it("still recovers when the request only read", () => {
    const fired = chatGate([{ name: "workspace_read", args: '{"path":"notes/rules.md"}' }]);
    expect(fired).toContain("text-only-no-action:recover_plan");
  });
});

describe("runFinalTurnGates after a gate has steered", () => {
  const answer = {
    text: "Die Kosten stiegen von 12.500 € auf 13.900 € (+11 %).",
    reasoningContent: ""
  };
  const gateCtx = () => {
    const { ctx } = gateContext({ servingClass: "local_fragile" });
    return {
      ...ctx,
      responseMode: "chat" as const,
      trimmed: answer.text,
      documentEvidence: { documentToolsRan: true, values: new Set(["12500", "13800"]) }
    };
  };
  const run = (spentSteers: number) => {
    const recordRecovery = vi.fn(() => ({ allowed: false }));
    const host = {
      recordRecovery,
      recoveryCount: (key: string) => (key === "final_turn_gate:numeric-claims" ? spentSteers : 0)
    };
    const verdict = runFinalTurnGates(host as never, {} as never, answer as never, gateCtx());
    return { verdict, recorded: recordRecovery.mock.calls.length };
  };

  it("judges the first answer, and asks the budget for the steer", () => {
    expect(run(0).recorded).toBe(1);
  });

  it("does not judge the correction note again, nor record a denied attempt", () => {
    const { verdict, recorded } = run(1);
    expect(recorded).toBe(0);
    expect(verdict.kind).toBe("fallthrough");
  });
});
