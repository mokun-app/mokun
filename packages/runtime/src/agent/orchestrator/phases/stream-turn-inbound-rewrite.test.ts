import { describe, expect, it } from "vitest";

import { ToolSurfaceState } from "../host-tool-surface-state.js";
import { rewriteInboundToolCalls } from "../../../skills/skill-tool-vocabulary-rewrite.js";
import type { ReplayTraceRecorder } from "../../../replay/trace-recorder.js";
import type { OrchestratorHost } from "./types.js";
import { rewriteInboundTurnToolCalls } from "./stream-turn-inbound-rewrite.js";

const history = { getHistory: () => [] } as unknown as OrchestratorHost["history"];

const calls = [
  {
    id: "c1",
    type: "function" as const,
    function: { name: "Bash", arguments: '{"command":"ls"}' }
  },
  {
    id: "c2",
    type: "function" as const,
    function: { name: "workspace_read", arguments: '{"path":"a.ts"}' }
  }
];

describe("rewriteInboundTurnToolCalls", () => {
  it("notes the model's own version of rewritten calls for the trace only", () => {
    const notes: Array<[string, { name: string; arguments: string }]> = [];
    const traceRecorder = {
      noteModelToolCall: (callId: string, call: { name: string; arguments: string }) =>
        notes.push([callId, call])
    } as unknown as ReplayTraceRecorder;

    const rewritten = rewriteInboundTurnToolCalls(
      { toolSurface: new ToolSurfaceState(), traceRecorder, history },
      calls
    );

    // The wire and history get exactly what the rewrite alone produces.
    expect(rewritten).toEqual(rewriteInboundToolCalls(calls, {}));
    expect(rewritten[0]?.function.name).toBe("shell_exec");
    expect(notes).toEqual([["c1", { name: "Bash", arguments: '{"command":"ls"}' }]]);
  });

  it("runs without a trace recorder", () => {
    const rewritten = rewriteInboundTurnToolCalls(
      { toolSurface: new ToolSurfaceState(), traceRecorder: undefined, history },
      calls
    );
    expect(rewritten[1]).toBe(calls[1]);
  });

  it("renames a call id the conversation already used, keeping the trace keyed by the final id", () => {
    const notes: string[] = [];
    const traceRecorder = {
      noteModelToolCall: (callId: string) => notes.push(callId)
    } as unknown as ReplayTraceRecorder;
    const used = {
      getHistory: () => [
        {
          role: "assistant" as const,
          content: "",
          tool_calls: [{ ...calls[0]!, id: "structured_2_0" }]
        }
      ]
    } as unknown as OrchestratorHost["history"];

    const rewritten = rewriteInboundTurnToolCalls(
      { toolSurface: new ToolSurfaceState(), traceRecorder, history: used },
      [{ ...calls[0]!, id: "structured_2_0" }]
    );

    expect(rewritten[0]?.id).toBe("structured_2_0~1");
    expect(notes).toEqual(["structured_2_0~1"]);
  });
});
