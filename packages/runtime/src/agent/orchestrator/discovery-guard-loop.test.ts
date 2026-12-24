/** Policy-plane reporting of the pre-guard path boundary. */
import { describe, expect, it, vi } from "vitest";

import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call/tool-call-pre-guards.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";

function makeSink(): ToolGuardSink & { systemMessages: string[]; controls: unknown[] } {
  const systemMessages: string[] = [];
  const controls: unknown[] = [];
  return {
    systemMessages,
    controls,
    addToolMessage: vi.fn(),
    addSystemMessage: (content) => systemMessages.push(content),
    addStructuredControl: (_key, state) => controls.push(state),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    recordTurnFailed: vi.fn()
  };
}

describe("path_boundary now reports through the policy plane (B1)", () => {
  function writeCall(id: string, name: string, path: string): ProviderToolCall {
    return {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify({ path, content: "x" }) }
    };
  }

  it("blocks a write into .codegraph and records a policy decision", async () => {
    const decisions: Array<{ guardId: string; verdict: string }> = [];
    const engine = new HarnessPolicyEngine((d) =>
      decisions.push({ guardId: d.guardId, verdict: d.verdict.kind })
    );
    const sink = makeSink();

    const result = await filterRegularToolCalls({
      regularCalls: [writeCall("w1", "workspace_create", ".codegraph/index.json")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine: engine,
      registryToolNames: ["workspace_create"],
      sink
    });

    expect(result.regularCalls).toHaveLength(0);
    // The whole point: the block is visible to the policy plane, so it reaches
    // traces and incidents instead of being an invisible throw inside a tool.
    expect(decisions.some((d) => d.guardId === "path_boundary")).toBe(true);
  });

  it("lets ordinary project writes through untouched", async () => {
    const result = await filterRegularToolCalls({
      regularCalls: [writeCall("w2", "workspace_create", "src/app.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine: new HarnessPolicyEngine(),
      registryToolNames: ["workspace_create"],
      sink: makeSink()
    });
    expect(result.regularCalls).toHaveLength(1);
  });

  it("refuses an out-of-workspace write here, because a pre-guard has no prompt", async () => {
    const result = await filterRegularToolCalls({
      regularCalls: [writeCall("w3", "workspace_create", "/etc/hosts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine: new HarnessPolicyEngine(),
      registryToolNames: ["workspace_create"],
      sink: makeSink()
    });
    // `ask` must never silently become `allow` where nobody can be asked.
    expect(result.regularCalls).toHaveLength(0);
  });

  describe("a skill file copy is judged by where it writes", () => {
    const copyCall = (id: string, args: Record<string, unknown>): ProviderToolCall => ({
      id,
      type: "function",
      function: { name: "read_skill_file", arguments: JSON.stringify(args) }
    });
    const run = (call: ProviderToolCall) =>
      filterRegularToolCalls({
        regularCalls: [call],
        spawnCallCount: 0,
        role: "main",
        loopCtx: new LoopTurnContext(),
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine: new HarnessPolicyEngine(),
        registryToolNames: ["read_skill_file"],
        sink: makeSink()
      });

    it("refuses a copy into the harness folder and one outside the workspace", async () => {
      for (const to of [".codegraph/index.json", "/etc/hosts"]) {
        const result = await run(
          copyCall(`c-${to}`, { skill: "design-website", path: "templates/a/example.html", to })
        );
        expect(result.regularCalls).toHaveLength(0);
      }
    });

    it("lets a copy into the project and a plain read of the source through", async () => {
      const copy = await run(
        copyCall("c1", {
          skill: "design-website",
          path: "templates/a/example.html",
          to: "artifacts/site/site.html"
        })
      );
      expect(copy.regularCalls).toHaveLength(1);
      const read = await run(
        copyCall("c2", { skill: "design-website", path: "../../../.codegraph/x.md" })
      );
      expect(read.regularCalls).toHaveLength(1);
    });
  });
});
