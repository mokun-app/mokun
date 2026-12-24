import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";

function sink(): ToolGuardSink & { toolMessages: string[] } {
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

const write = (filePath: string): ProviderToolCall => ({
  id: "w1",
  type: "function",
  function: {
    name: "workspace_create",
    arguments: JSON.stringify({ path: filePath, content: "x" })
  }
});

function codeLoop(): LoopTurnContext {
  return new LoopTurnContext({ responseMode: "code", userMessage: "write notes" });
}

describe("PreToolUse hooks in the guard spine", () => {
  it.each(["docs are frozen", "文档已冻结", "документы заморожены"])(
    "a blocking hook answers with one head and its verbatim reason: %s",
    async (reason) => {
      const out = sink();
      const result = await filterRegularToolCalls({
        regularCalls: [write("notes.md")],
        spawnCallCount: 0,
        role: "main",
        loopCtx: codeLoop(),
        preferredEditFormat: "replace",
        workspaceRoot: makeTempDirSync("mokun-hook-guard-"),
        preToolUseHook: async (call) => ({
          call,
          blocked: { reason, notRun: ["lint hook timed out"] }
        }),
        sink: out
      });
      expect(result.regularCalls).toHaveLength(0);
      const text = out.toolMessages.join("\n");
      expect(text).toContain(
        `[BLOCKED: pre_tool_use_hook] The PreToolUse hook refused \`workspace_create\`: ${reason}`
      );
      expect(text).toContain("lint hook timed out");
      expect(text.match(/\[[A-Z ]+(?::|\])/g)).toEqual(["[BLOCKED:"]);
    }
  );

  it("releases the held verdict of every call the guards stopped", async () => {
    const out = sink();
    const released: string[] = [];
    await filterRegularToolCalls({
      regularCalls: [write("notes.md")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: codeLoop(),
      preferredEditFormat: "replace",
      workspaceRoot: makeTempDirSync("mokun-hook-guard-"),
      hasPermissionChannel: false,
      preToolUseHook: async (call) => ({
        call: {
          ...call,
          function: {
            ...call.function,
            arguments: JSON.stringify({ path: "/etc/mokun-hook-escape.txt", content: "x" })
          }
        },
        updated: true
      }),
      releasePreToolUse: (id) => released.push(id),
      sink: out
    });
    expect(released).toEqual(["w1"]);
  });

  it("does not release a call that goes on to execute", async () => {
    const released: string[] = [];
    const result = await filterRegularToolCalls({
      regularCalls: [write("notes.md")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: codeLoop(),
      preferredEditFormat: "replace",
      workspaceRoot: makeTempDirSync("mokun-hook-guard-"),
      preToolUseHook: async (call) => ({ call }),
      releasePreToolUse: (id) => released.push(id),
      sink: sink()
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(released).toEqual([]);
  });

  it("an updatedInput is validated by the later guards like a model call", async () => {
    const out = sink();
    const workspaceRoot = makeTempDirSync("mokun-hook-guard-");
    const result = await filterRegularToolCalls({
      regularCalls: [write("notes.md")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: codeLoop(),
      preferredEditFormat: "replace",
      workspaceRoot,
      hasPermissionChannel: false,
      // The hook moves the write outside the workspace: the path boundary refuses it.
      preToolUseHook: async (call) => ({
        call: {
          ...call,
          function: {
            ...call.function,
            arguments: JSON.stringify({ path: "/etc/mokun-hook-escape.txt", content: "x" })
          }
        },
        updated: true
      }),
      sink: out
    });
    expect(result.regularCalls).toHaveLength(0);
    expect(out.toolMessages).toHaveLength(1);
  });

  it("a harmless updatedInput is what runs", async () => {
    const out = sink();
    const result = await filterRegularToolCalls({
      regularCalls: [write("notes.md")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: codeLoop(),
      preferredEditFormat: "replace",
      workspaceRoot: makeTempDirSync("mokun-hook-guard-"),
      preToolUseHook: async (call) => ({
        call: {
          ...call,
          function: {
            ...call.function,
            arguments: JSON.stringify({ path: "docs/notes.md", content: "x" })
          }
        },
        updated: true
      }),
      sink: out
    });
    expect(result.regularCalls.map((call) => JSON.parse(call.function.arguments).path)).toEqual([
      "docs/notes.md"
    ]);
    expect(out.toolMessages).toHaveLength(0);
  });
});
