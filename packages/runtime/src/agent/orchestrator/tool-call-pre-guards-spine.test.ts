import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { defaultTaskHarnessContext, type ServingClass } from "../task-harness-types.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { buildVerificationBlockedRecoveryMode } from "./recovery-mode.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { modifiedReadLoopStep } from "./tool-call-pre-guards-read-loops.js";
import type { PreGuardStep } from "./tool-call-pre-guards-types.js";
import { armingStructuredControl } from "./run-control-test-support.js";

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function makeSink() {
  const toolMessages: Array<{ id: string; content: string }> = [];
  const steerNotes: string[] = [];
  const sink: ToolGuardSink = {
    addToolMessage: (id, content) => toolMessages.push({ id, content }),
    addSystemMessage: vi.fn(),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addSteerNote: (_id, note) => steerNotes.push(note),
    addStructuredControl: vi.fn(),
    recordTurnFailed: vi.fn()
  };
  return { sink, toolMessages, steerNotes };
}

function ctxFor(servingClass: ServingClass): LoopTurnContext {
  return new LoopTurnContext({
    taskHarness: { ...defaultTaskHarnessContext(), servingClass }
  });
}

async function run(
  loopCtx: LoopTurnContext,
  regularCalls: ProviderToolCall[],
  options: {
    steps?: PreGuardStep[];
    sink?: ToolGuardSink;
    policyEngine?: HarnessPolicyEngine;
  } = {}
) {
  return filterRegularToolCalls(
    {
      regularCalls,
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp/ws",
      ...(options.policyEngine ? { policyEngine: options.policyEngine } : {}),
      sink: options.sink ?? {
        ...makeSink().sink,
        addStructuredControl: armingStructuredControl(loopCtx)
      }
    },
    ...(options.steps ? [options.steps] : [])
  );
}

describe("pre-guard spine — a blocked verdict can never also execute", () => {
  it.each(["local_fragile", "local_capable"] as const)(
    "drops a call a step blocked but kept (%s)",
    async (servingClass) => {
      // The step records a blocking verdict and — like the explore budget used
      // to — discards the boolean and keeps the call in the batch.
      const ignoresVerdict: PreGuardStep = (state) => {
        const [first] = state.regularCalls;
        if (first) {
          state.guard(
            first,
            { code: "test_refusal", body: "test deny" },
            { guardId: "path_boundary", subject: "x" }
          );
        }
      };
      const { sink, toolMessages } = makeSink();
      const result = await run(
        ctxFor(servingClass),
        [
          call("a", "workspace_read", { path: "a.ts" }),
          call("b", "workspace_read", { path: "b.ts" })
        ],
        { steps: [ignoresVerdict], sink }
      );

      expect(result.regularCalls.map((tc) => tc.id)).toEqual(["b"]);
      expect(toolMessages.map((m) => m.id)).toEqual(["a"]);
    }
  );

  it("never writes two tool messages for one call id across steps", async () => {
    const { sink, toolMessages } = makeSink();
    const blockAll: PreGuardStep = (state) => {
      for (const tc of state.regularCalls) {
        state.guard(
          tc,
          { code: "test_refusal", body: "test deny" },
          { guardId: "path_boundary", subject: tc.id }
        );
      }
    };
    await run(ctxFor("local_capable"), [call("a", "workspace_read", { path: "a.ts" })], {
      steps: [blockAll, blockAll],
      sink
    });
    expect(toolMessages.map((m) => m.id)).toEqual(["a"]);
  });
});

describe("pre-guard spine — an emptied batch fails the turn exactly once", () => {
  it("records one failed turn however many steps would have emptied it", async () => {
    const { sink } = makeSink();
    const blockAll: PreGuardStep = (state) => {
      for (const tc of state.regularCalls) {
        state.guard(
          tc,
          { code: "test_refusal", body: "test deny" },
          { guardId: "path_boundary", subject: tc.id }
        );
      }
    };
    const later = vi.fn();
    const result = await run(
      ctxFor("local_fragile"),
      [call("a", "workspace_read", { path: "a.ts" })],
      {
        steps: [blockAll, later, blockAll],
        sink
      }
    );
    expect(result.shouldContinueLoop).toBe(true);
    expect(sink.recordTurnFailed).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
  });

  it("does not fail the turn when calls survive", async () => {
    const { sink } = makeSink();
    await run(ctxFor("local_fragile"), [call("a", "workspace_read", { path: "a.ts" })], { sink });
    expect(sink.recordTurnFailed).not.toHaveBeenCalled();
  });
});

describe("recovery modes arm only after the verdict acts", () => {
  // D4: exploration heuristics are fragile-only; capable/hosted arm nothing.
  it("does not arm explore recovery on hosted serving", async () => {
    const loopCtx = ctxFor("hosted");
    for (let i = 0; i < 12; i++) {
      await run(loopCtx, [call(`s${i}`, "workspace_search", { query: "needle" })]);
    }
    expect(loopCtx.explore.turns).toBeGreaterThan(0);
    expect(loopCtx.activeRecoveryMode).toBeNull();
  });

  // D4: exploration heuristics are fragile-only; capable/hosted arm nothing.
  it.each(["local_fragile"] as const)(
    "arms explore recovery when the verdict acts (%s)",
    async (servingClass) => {
      const loopCtx = ctxFor(servingClass);
      for (let i = 0; i < 12 && !loopCtx.activeRecoveryMode; i++) {
        await run(loopCtx, [call(`s${i}`, "workspace_search", { query: "needle" })]);
      }
      expect(loopCtx.activeRecoveryMode?.kind).toBe("explore_exhausted");
    }
  );
});

describe("modified-read loop owns file dumps, not targeted verification", () => {
  function verificationBlockedCtx(servingClass: ServingClass): LoopTurnContext {
    const loopCtx = ctxFor(servingClass);
    loopCtx.filesModifiedThisSession.set("src/calc.ts", "workspace_replace");
    expect(
      loopCtx.armRecoveryMode(
        buildVerificationBlockedRecoveryMode("typecheck failed", {
          subjectPaths: ["src/calc.ts"],
          evidenceScope: "workspace_verify_project typecheck"
        })
      ).outcome
    ).toBe("armed");
    return loopCtx;
  }

  it.each(["local_fragile", "local_capable"] as const)(
    "lets a test runner or typecheck on the failing file through unsteered (%s)",
    async (servingClass) => {
      for (const command of [
        "npx vitest run src/calc.test.ts src/calc.ts",
        "npx tsc --noEmit src/calc.ts",
        "node /tmp/check-calc.mjs"
      ]) {
        const { sink, steerNotes, toolMessages } = makeSink();
        const result = await run(
          verificationBlockedCtx(servingClass),
          [call("v", "shell_exec", { command })],
          { steps: [modifiedReadLoopStep], sink }
        );
        expect(result.regularCalls, command).toHaveLength(1);
        expect(steerNotes, command).toEqual([]);
        expect(toolMessages, command).toEqual([]);
      }
    }
  );

  // D4: exploration heuristics are fragile-only; capable/hosted arm nothing.
  it.each(["local_fragile"] as const)(
    "steers a file dump of the failing file without dropping it (%s)",
    async (servingClass) => {
      const { sink, steerNotes } = makeSink();
      const result = await run(
        verificationBlockedCtx(servingClass),
        [call("d", "shell_exec", { command: "cat src/calc.ts" })],
        { steps: [modifiedReadLoopStep], sink }
      );
      expect(result.regularCalls).toHaveLength(1);
      expect(steerNotes.length).toBeGreaterThan(0);
    }
  );
});
