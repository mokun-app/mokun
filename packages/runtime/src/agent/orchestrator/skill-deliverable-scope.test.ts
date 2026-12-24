/**
 * B7 — `skill_deliverable_scope` decided to block and the call ran anyway.
 *
 * The id was never added to `policy/guard-registry.ts`, so under the production
 * policy engine `getGuardDefinition` resolved it to the
 * safe fallback `tier: "steer"`. A steer verdict makes `applyPolicyGuard` return
 * false, the guard leaves the call in the batch, and the off-scope deliverable
 * is written — while its two registered siblings, `skill_artifact_scope` and
 * `skill_package_scope`, deny.
 */

import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call/tool-call-pre-guards.js";
import { makeTempDir } from "@mokun/core/test-support";

function makeSink(): ToolGuardSink & { toolMessages: string[] } {
  const toolMessages: string[] = [];
  return {
    toolMessages,
    addToolMessage: (_id, content) => toolMessages.push(content),
    addSystemMessage: vi.fn(),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addSteerNote: vi.fn(),
    addStructuredControl: vi.fn(),
    recordTurnFailed: vi.fn()
  };
}

function makeWriteCall(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path: filePath, content: "<html></html>" })
    }
  };
}

async function runOffScopeDeliverableWrite() {
  // Real dir so the policy's "does this file already exist" check answers no.
  const workspaceRoot = await makeTempDir("skill-scope-");
  const sink = makeSink();
  const result = await filterRegularToolCalls({
    regularCalls: [makeWriteCall("w1", "deck.html")],
    spawnCallCount: 0,
    role: "main",
    loopCtx: new LoopTurnContext(),
    preferredEditFormat: "replace",
    workspaceRoot,
    sink,
    skillWorkspacePolicy: {
      suppressArtifactTools: true,
      deniedOutputs: ["html"],
      activeSkillRoots: [],
      workspaceRoot
    },
    policyEngine: new HarnessPolicyEngine()
  });
  return { result, sink };
}

describe("B7 — a skill-scope deny is a deny", () => {
  it("blocks an off-scope HTML deliverable instead of steering past it", async () => {
    const { result, sink } = await runOffScopeDeliverableWrite();

    // Measured before the registry entry: length 1 — the write went through.
    expect(result.regularCalls).toHaveLength(0);
    expect(sink.toolMessages.join("\n")).toContain("skill_output");
  });

  it("routes the decision through the policy engine as a deny", async () => {
    const decisions: string[] = [];
    const workspaceRoot = await makeTempDir("skill-scope-");
    const engine = new HarnessPolicyEngine();
    const original = engine.evaluate.bind(engine);
    engine.evaluate = (input) => {
      const decision = original(input);
      if (input.guardId === "skill_deliverable_scope") {
        decisions.push(`${decision.configuredTier}/${decision.verdict.kind}`);
      }
      return decision;
    };

    await filterRegularToolCalls({
      regularCalls: [makeWriteCall("w1", "deck.html")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace",
      workspaceRoot,
      sink: makeSink(),
      skillWorkspacePolicy: {
        suppressArtifactTools: true,
        deniedOutputs: ["html"],
        activeSkillRoots: [],
        workspaceRoot
      },
      policyEngine: engine
    });

    // Before the fix this read "steer/steer" — the unregistered-id fallback.
    expect(decisions).toEqual(["deny/deny"]);
  });
});
