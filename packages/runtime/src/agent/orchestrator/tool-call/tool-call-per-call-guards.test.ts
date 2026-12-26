import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { HarnessPolicyEngine } from "../../policy/policy-engine.js";
import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import {
  guardWorkspace,
  SHARED_GUARD_CASES,
  SHARED_PRECEDENCE_CASES,
  untrustedLedger,
  type GuardScenario
} from "../../turn/tool-call/per-call-guard-test-support.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { perCallPipelineStep } from "./tool-call-per-call-guards.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";

/** Runs one call through the parent's per-call step; `refusal` is what the model reads. */
async function guard(call: ProviderToolCall, scenario: GuardScenario) {
  const workspaceRoot = await guardWorkspace();
  let refusal: string | undefined;
  const sink: ToolGuardSink = {
    addToolMessage: (_id, content) => {
      refusal = content;
    },
    emitToolCall: () => undefined,
    emitToolResult: () => undefined,
    addStructuredControl: () => undefined,
    recordTurnFailed: () => undefined
  };
  const result = await filterRegularToolCalls(
    {
      regularCalls: [call],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext({ taskHarness: defaultTaskHarnessContext() }),
      preferredEditFormat: "replace",
      workspaceRoot,
      policyEngine: new HarnessPolicyEngine(),
      untrustedContentLedger: untrustedLedger(),
      ...(scenario.skillPolicy
        ? { skillWorkspacePolicy: scenario.skillPolicy(workspaceRoot) }
        : {}),
      sink
    },
    [perCallPipelineStep]
  );
  return { runs: result.regularCalls.length === 1, refusal };
}

describe("parent loop, every shared entry of the per-call guard list", () => {
  it.each(SHARED_GUARD_CASES)(
    "$entry refuses its call and lets the other pass",
    async (guardCase) => {
      expect(await guard(guardCase.refused, guardCase)).toEqual({
        runs: false,
        refusal: expect.stringContaining(guardCase.refusal)
      });
      expect(await guard(guardCase.allowed, guardCase)).toEqual({ runs: true });
    }
  );

  it.each(SHARED_PRECEDENCE_CASES)("$winner answers before $over", async (precedence) => {
    expect(await guard(precedence.refused, precedence)).toEqual({
      runs: false,
      refusal: expect.stringContaining(precedence.refusal)
    });
  });
});
