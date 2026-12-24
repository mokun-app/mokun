import { describe, expect, it, vi } from "vitest";

import { formatMcpCircuitOpenError } from "../../../mcp/mcp-result.js";
import { LoopGuard } from "../loop-guards.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { isNoMutateStuckPattern, runLoopRecovery } from "../loop-recovery.js";
import { isPrecisionEditFailure } from "../../../tools/workspace-write/edit-guidance.js";
import {
  applyFailureLoopRecovery,
  describeFailedBatch,
  mcpUnavailableAdvisory
} from "./tool-call-post-effects-loop-failure.js";
import { renderRunControlState } from "../run-controls-render.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { armingStructuredControl } from "../run-control-test-support.js";

const MISS = "Error: old_string not found in src/app.ts\nclosest match at line 12";

function call(name: string, id: string, args: Record<string, unknown>) {
  return {
    id,
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  };
}

function failed(id: string, name: string, content: string) {
  return {
    id,
    name,
    content,
    provenance: {
      toolName: name,
      provenanceClass: "neutral_conduit" as const,
      urls: [],
      domains: [],
      shingleHashes: new Uint32Array(0)
    }
  };
}

function batchCtx(
  loopGuard: LoopGuard,
  loopCtx: LoopTurnContext,
  n: number,
  run = vi.fn(),
  request = vi.fn(() => ({ allowed: true, attempt: 1, limit: 3 }))
) {
  return {
    regularCalls: [
      call("workspace_replace", `call_8f3a${n}`, {
        path: "src/app.ts",
        old_string: "a",
        new_string: "b"
      })
    ],
    results: [failed(`call_8f3a${n}`, "workspace_replace", MISS)],
    role: "main",
    loopCtx,
    loopGuard,
    isCodeMode: true,
    preferredEditFormat: "replace",
    requestLoopRecovery: request,
    runLoopRecovery: run,
    sink: { addSystemMessage: vi.fn(), addStructuredControl: armingStructuredControl(loopCtx) }
  } as unknown as PostEffectContext;
}

describe("failing-batch loop recovery", () => {
  it("names the tool, path and error line, not provider call ids", async () => {
    const loopGuard = new LoopGuard();
    const loopCtx = new LoopTurnContext();
    const runRecovery = vi.fn(
      async (_subject: string, _desc: string, _role: string) => "use a larger old_string"
    );
    const request = vi.fn((input: { subject: string; causeCode?: string }) => ({
      allowed: true,
      attempt: 1,
      limit: 3,
      input
    }));
    for (let n = 0; n < 3; n++) {
      await applyFailureLoopRecovery(
        batchCtx(loopGuard, loopCtx, n, runRecovery, request as never)
      );
    }
    const subject = request.mock.calls
      .map(([input]) => input)
      .find((input) => input.causeCode === undefined)!.subject;
    expect(subject).toBe("workspace_replace");
    expect(runRecovery.mock.calls[0]![0]).toBe("workspace_replace");
    expect(isPrecisionEditFailure(subject)).toBe(true);
    expect(isNoMutateStuckPattern(subject)).toBe(false);
    expect(loopCtx.activeRecoveryMode?.subjectPaths).toEqual(["src/app.ts"]);
    expect(loopCtx.activeRecoveryMode?.summary).toContain("workspace_replace on src/app.ts");
    expect(loopCtx.activeRecoveryMode?.summary).toContain(
      "Last error: Error: old_string not found in src/app.ts"
    );
    expect(loopCtx.activeRecoveryMode?.summary).not.toContain("call_8f3a");
  });

  it("dedupes tool names and caps the paths", () => {
    const calls = ["a", "b", "c", "d"].map((p, i) =>
      call("workspace_replace", `id${i}`, { path: `src/${p}.ts`, old_string: "x", new_string: "y" })
    );
    const described = describeFailedBatch(
      calls,
      calls.map((c) => failed(c.id, "workspace_replace", "Error: nope"))
    );
    expect(described.tools).toBe("workspace_replace");
    expect(described.paths).toHaveLength(3);
  });

  it("puts the edit-loop hint into the router prompt for a named edit tool", async () => {
    const seen: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content: unknown }> }) {
        seen.push(JSON.stringify(request.messages));
        yield { choices: [{ delta: { content: "try a larger needle" }, finish_reason: "stop" }] };
      }
    };
    await runLoopRecovery({
      stuckOn: "workspace_replace",
      loopDescription: "failing batches",
      activeRole: "main",
      recentHistory: [],
      modelForRole: async () => ({ modelId: "m" }),
      resolveEditFormat: async () => "replace",
      gateway
    } as never);
    expect(seen.join("")).toContain("workspace_replace failed");
    expect(seen.join("")).toContain('loop recovery for \\"workspace_replace\\"');
  });
});

describe("dead-MCP notice", () => {
  it("is a one-shot recovery advisory, not a history message", async () => {
    const sink = { addSystemMessage: vi.fn(), addStructuredControl: vi.fn() };
    const ctx = {
      ...batchCtx(new LoopGuard(), new LoopTurnContext(), 0),
      regularCalls: [call("mcp_jira_search", "m1", {})],
      results: [
        failed("m1", "mcp_jira_search", formatMcpCircuitOpenError("jira", "mcp_jira_search"))
      ],
      sink
    } as unknown as PostEffectContext;
    const action = await applyFailureLoopRecovery(ctx);
    expect(action).toMatchObject({ kind: "retry" });
    expect(sink.addSystemMessage).not.toHaveBeenCalled();
    expect(sink.addStructuredControl).toHaveBeenCalledWith(
      "mcp-unavailable",
      mcpUnavailableAdvisory("jira"),
      { oneShot: true }
    );
  });

  it("reads a thrown call as down, and a server's own error text as an ordinary failure", async () => {
    const run = async (content: string, threw: boolean) => {
      const sink = { addSystemMessage: vi.fn(), addStructuredControl: vi.fn() };
      await applyFailureLoopRecovery({
        ...batchCtx(new LoopGuard(), new LoopTurnContext(), 0),
        regularCalls: [call("mcp_jira_search", "m1", {})],
        results: [
          { ...failed("m1", "mcp_jira_search", content), ...(threw ? { threw: true } : {}) }
        ],
        sink
      } as unknown as PostEffectContext);
      return sink.addStructuredControl.mock.calls.length;
    };
    const wording =
      '{"success":false,"error":"Search timed out after 30 days; index not connected"}';
    expect(await run(wording, false)).toBe(0);
    expect(await run("[tool mcp_jira_search execution failed: boom]", true)).toBe(1);
  });

  it("tells which servers failed, what to do next and what to avoid", () => {
    const text = renderRunControlState(mcpUnavailableAdvisory("jira, github"), "verbose");
    expect(text).toBe(
      "All tools in this batch failed because MCP server(s) jira, github are down, timed out, or circuit-open. " +
        "Required next action: tell the user which integration failed and continue with what you already know, or ask them to reconnect MCP. " +
        "Avoid: `mcp_* tool calls for jira, github`."
    );
    expect(mcpUnavailableAdvisory("jira").family).toBe("recovery");
  });
});
