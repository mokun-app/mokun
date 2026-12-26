import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { classifySubAgentResult } from "../orchestrator/sub-agent-partial.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentType, ToolDescriptor } from "./types.js";

/**
 * A re-ask of a turn that ran nothing spends a recovery budget. The turn cap of
 * these runs is far above every limit, so an unbounded path fails on it.
 */
const TURN_CAP = 40;

interface Turn {
  calls?: Array<{ name: string; args: string }>;
  finish?: "stop" | "length";
  text?: string;
  rejected?: true;
}

const report: Turn = { text: "Findings: src/a.ts:12 owns the loop." };
const read: Turn = { calls: [{ name: "workspace_read", args: '{"path":"src/a.ts"}' }] };
const malformed: Turn = { calls: [{ name: "workspace_read", args: "]]]" }] };
const refusedCall = { name: "shell_run", args: '{"command":"rm -rf build"}' };
const refused: Turn = { calls: [refusedCall] };
const cutCall = (name: string): Turn => ({
  calls: [{ name, args: '{"title":"Bericht","theme":{"font":"x"}' }],
  finish: "length"
});
/** A create over an existing file the output limit cut: held back, nothing runs. */
const cutWrite = (file: string): Turn => ({
  calls: [{ name: "workspace_create", args: `{"path":"${file}","content":"ab` }],
  finish: "length"
});
const times = (turn: Turn, count: number): Turn[] => Array<Turn>(count).fill(turn);

function chunks(turn: Turn, id: number): ChatCompletionChunk[] {
  const toolCalls = turn.calls?.map((call, index) => ({
    index,
    id: `call_${id}_${index}`,
    type: "function",
    function: { name: call.name, arguments: call.args }
  }));
  const delta = toolCalls ? { tool_calls: toolCalls } : { content: turn.text };
  return [
    { choices: [{ index: 0, delta: delta as never, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: turn.finish ?? "stop" }] }
  ];
}

const tool = (name: string): ToolDescriptor => ({
  name,
  description: name,
  parameters: { type: "object", properties: { path: { type: "string" } } },
  execute: async () => JSON.stringify({ success: true, content: "text" })
});

async function run(script: Turn[], agentType: SubAgentType = "general") {
  const root = makeTempDirSync("sub-agent-retry-budgets-");
  for (const file of ["a", "b", "c", "d", "e", "f", "g"]) {
    writeFileSync(path.join(root, `${file}.txt`), "old bytes\n");
  }
  let requests = 0;
  const gateway = {
    async *streamChatCompletion() {
      const turn = script[requests++] ?? report;
      if (turn.rejected) {
        throw new ProviderStreamError("repeated tool parameter", {
          code: "invalid_model_output",
          type: "server_error"
        });
      }
      yield* chunks(turn, requests);
    }
  };
  const result = await runSubAgentSession(
    createSubAgentSession({
      parentId: "parent",
      goal: "Look at the project",
      contextFiles: [],
      agentType,
      cwd: root,
      parentTools: ["workspace_read", "workspace_create", "create_document", "shell_run"].map(tool),
      gateway: gateway as never,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: TURN_CAP
    })
  );
  return { result, requests };
}

async function expectStopped(script: Turn[], after: number, reason: string, type?: SubAgentType) {
  const { result, requests } = await run(script, type);
  expect(requests).toBe(after);
  expect(result.output).toContain(`[sub-agent aborted after repeated ${reason}]`);
  expect(result.completedNaturally).toBe(false);
  expect(classifySubAgentResult(result.output)).toBe("partial");
}

async function expectFinished(script: Turn[], type?: SubAgentType) {
  const { result, requests } = await run(script, type);
  expect(requests).toBe(script.length + 1);
  expect(result.completedNaturally).toBe(true);
  expect(result.output).not.toContain("sub-agent aborted");
}

describe("sub-agent — tool arguments that cannot be repaired", () => {
  it("stops after the malformed-call budget", async () => {
    await expectStopped(times(malformed, TURN_CAP), 5, "malformed tool calls");
  });

  it("shares that budget with refused model output", async () => {
    const rejected: Turn = { rejected: true };
    await expectStopped(
      [...times(rejected, 2), ...times(malformed, TURN_CAP)],
      5,
      "malformed tool calls"
    );
  });

  it("lets a run that keeps working finish within the budget", async () => {
    await expectFinished(times(malformed, 4).flatMap((turn) => [turn, read]));
  });
});

describe("sub-agent — a turn whose only call was cut", () => {
  it("stops after the budget of one tool", async () => {
    await expectStopped(times(cutCall("create_document"), TURN_CAP), 3, "cut-off tool calls");
  });

  it("stops at the ceiling across tools", async () => {
    const tools = ["workspace_read", "create_document", "shell_run", "a_tool"];
    const script = tools.flatMap((name) => times(cutCall(name), 2));
    await expectStopped(script, 7, "cut-off tool calls");
  });

  it("lets a run that sends the call again in parts finish", async () => {
    await expectFinished([...times(cutCall("create_document"), 2), read, read]);
  });
});

describe("sub-agent — a cut write that would replace existing bytes", () => {
  it("stops after the budget of one path", async () => {
    await expectStopped(times(cutWrite("a.txt"), TURN_CAP), 3, "cut-off writes");
  });

  it("stops at the ceiling across paths", async () => {
    const script = ["a", "b", "c", "d"].flatMap((file) => times(cutWrite(`${file}.txt`), 2));
    await expectStopped(script, 7, "cut-off writes");
  });

  it("lets a run that moves on finish", async () => {
    await expectFinished([...times(cutWrite("a.txt"), 2), read, ...times(cutWrite("b.txt"), 2)]);
  });
});

describe("sub-agent — an explore agent whose calls are all refused", () => {
  it("stops after the refused-batch budget", async () => {
    await expectStopped(times(refused, TURN_CAP), 17, "refused tool calls", "explore");
  });

  it("does not count a batch that also reads", async () => {
    const mixed: Turn = { calls: [refusedCall, ...read.calls!] };
    await expectFinished(times(mixed, 20), "explore");
  });

  it("lets a run within the budget finish", async () => {
    await expectFinished(
      times(refused, 16).flatMap((turn) => [turn, read]),
      "explore"
    );
  });
});
