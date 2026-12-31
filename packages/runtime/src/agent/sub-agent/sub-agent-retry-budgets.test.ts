import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { subAgentOutcome } from "../orchestrator/sub-agent-partial.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import { SAFE_DEFAULT_SUB_AGENT_HARNESS } from "./sub-agent-per-call-guards.js";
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
  reasoning?: string;
  rejected?: true;
}

const explore: RunOptions = { agentType: "explore" };
const write: Turn = {
  calls: [{ name: "workspace_create", args: '{"path":"w.txt","content":"x"}' }]
};
const rejected: Turn = { rejected: true };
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
  const delta = {
    ...(toolCalls ? { tool_calls: toolCalls } : {}),
    ...(turn.text ? { content: turn.text } : {}),
    ...(turn.reasoning ? { reasoning_content: turn.reasoning } : {})
  };
  return [
    { choices: [{ index: 0, delta: delta as never, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: turn.finish ?? "stop" }] }
  ];
}

const tool = (name: string): ToolDescriptor => ({
  name,
  description: name,
  parameters: { type: "object", properties: { path: { type: "string" } } },
  execute: async (raw) =>
    JSON.stringify(
      raw.includes("missing")
        ? { success: false, error: "no such file" }
        : { success: true, path: "w.txt", content: "text" }
    )
});

interface RunOptions {
  agentType?: SubAgentType;
  servingClass?: "hosted";
  /** A permission chain that answers every shell call itself, in words that are no failure. */
  denyShell?: true;
}

const denyShell: ToolMiddleware = (next) => async (call) =>
  call.function.name === "shell_run" ? "Held for later." : next(call);

async function run(script: Turn[], options: RunOptions = {}) {
  const root = makeTempDirSync("sub-agent-retry-budgets-");
  for (const file of ["a", "b", "c", "d", "e", "f", "g"]) {
    writeFileSync(path.join(root, `${file}.txt`), "old bytes\n");
  }
  let requests = 0;
  let lastRequest = "";
  const gateway = {
    async *streamChatCompletion(request: unknown) {
      lastRequest = JSON.stringify(request);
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
      agentType: options.agentType ?? "general",
      cwd: root,
      ...(options.denyShell ? { toolMiddlewares: [denyShell] } : {}),
      ...(options.servingClass
        ? {
            parentBrief: {
              harness: { ...SAFE_DEFAULT_SUB_AGENT_HARNESS, servingClass: options.servingClass }
            }
          }
        : {}),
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
  return { result, requests, lastRequest };
}

async function expectStopped(script: Turn[], after: number, reason: string, options?: RunOptions) {
  const { result, requests } = await run(script, options);
  expect(requests).toBe(after);
  expect(result.output).toContain(`[sub-agent aborted after repeated ${reason}]`);
  expect(result.completedNaturally).toBe(false);
  expect(subAgentOutcome(result)).toBe("partial");
  return result;
}

async function expectFinished(script: Turn[], options?: RunOptions) {
  const { result, requests } = await run(script, options);
  expect(requests).toBe(script.length + 1);
  expect(result.completedNaturally).toBe(true);
  expect(result.output).not.toContain("sub-agent aborted");
}

describe("sub-agent — tool arguments that cannot be repaired", () => {
  it("stops after the malformed-call budget", async () => {
    await expectStopped(times(malformed, TURN_CAP), 5, "malformed tool calls");
  });

  it("shares that budget with refused model output", async () => {
    await expectStopped(
      [...times(rejected, 2), ...times(malformed, TURN_CAP)],
      5,
      "malformed tool calls"
    );
  });

  it.each([
    ["refused output", [...times(malformed, 4), rejected]],
    ["unrepairable arguments", [...times(rejected, 4), malformed]]
  ])("ends the same way when %s spends the last of it, keeping the work", async (_, tail) => {
    const narrated: Turn = { ...write, text: "Created the file." };
    const script = [narrated, ...tail];
    const result = await expectStopped(script, 6, "malformed tool calls");
    expect(result.output).not.toContain("<error>");
    expect(result.output).toContain("Created the file.");
    expect(result.filesWritten).toEqual(["w.txt"]);
  });

  it.each([undefined, "hosted" as const])(
    "treats a broken call beside reasoning as a broken call (%s serving)",
    async (servingClass) => {
      const thinking: Turn = { ...malformed, reasoning: "Let me read it." };
      const options = servingClass ? { servingClass } : {};
      await expectStopped(times(thinking, TURN_CAP), 5, "malformed tool calls", options);
      const retry = await run([thinking], options);
      expect(retry.lastRequest).toContain("malformed JSON that could not be repaired");
    }
  );

  it("gives the budget back after a batch that ran", async () => {
    await expectFinished(times(malformed, 12).flatMap((turn) => [turn, read]));
  });

  it("stops a run that alternates for ever at the ceiling", async () => {
    const script = times(malformed, TURN_CAP).flatMap((turn) => [turn, read]);
    await expectStopped(script, 25, "malformed tool calls");
  });

  it("is not given back by a batch in which nothing ran", async () => {
    const script = times(malformed, TURN_CAP).flatMap((turn) => [turn, refused]);
    await expectStopped(script, 9, "malformed tool calls", explore);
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

describe("sub-agent — a cut call beside complete calls", () => {
  const beside: Turn = {
    calls: [...read.calls!, ...cutCall("create_document").calls!],
    finish: "length"
  };

  it("spends the same budget, though the complete call runs", async () => {
    await expectStopped(times(beside, TURN_CAP), 3, "cut-off tool calls");
  });

  it("lets a run within the budget finish", async () => {
    await expectFinished([beside, beside, read]);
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
    await expectStopped(times(refused, TURN_CAP), 17, "refused tool calls", explore);
  });

  it("does not count a batch that also reads", async () => {
    const mixed: Turn = { calls: [refusedCall, ...read.calls!] };
    await expectFinished(times(mixed, 20), explore);
  });

  it("lets a run within the budget finish", async () => {
    await expectFinished(
      times(refused, 16).flatMap((turn) => [turn, read]),
      explore
    );
  });

  it.each([
    ["a read that failed", { name: "workspace_read", args: '{"path":"missing"}' }],
    ["a call that named no tool", { name: "no_such_tool", args: "{}" }]
  ])("counts a refusal beside %s as a failed turn instead", async (_, sibling) => {
    const script = times({ calls: [refusedCall, sibling] }, TURN_CAP);
    const { result, requests } = await run(script, { denyShell: true });
    expect(requests).toBe(3);
    expect(result.stoppedBy).toBe("subAgentFailedTurns");
  });

  it("counts a call the permission chain answered", async () => {
    await expectStopped(times(refused, TURN_CAP), 17, "refused tool calls", { denyShell: true });
  });
});

describe("sub-agent — turns in which no call succeeded", () => {
  const failedRead = { name: "workspace_read", args: '{"path":"missing"}' };
  const mixed: Turn = { calls: [refusedCall, failedRead] };

  it("ends a run that mixes a refusal and a failure at the all-failed limit", async () => {
    const result = await expectStoppedAfterFailures(times(mixed, TURN_CAP), 3);
    expect(result.stoppedBy).toBe("subAgentFailedTurns");
  });

  it("is not given back by a turn that was refused as a whole", async () => {
    await expectStoppedAfterFailures([mixed, refused, mixed, refused, mixed], 5);
  });

  it("is given back by a turn with a success", async () => {
    await expectFinished(
      times(mixed, 8).flatMap((turn) => [turn, turn, read]),
      explore
    );
  });
});

async function expectStoppedAfterFailures(script: Turn[], after: number) {
  const { result, requests } = await run(script, explore);
  expect(requests).toBe(after);
  expect(result.output).toContain("[sub-agent aborted after 3 consecutive tool failures:");
  expect(subAgentOutcome(result)).toBe("partial");
  return result;
}

describe("sub-agent — turns without text or call", () => {
  it.each([
    ["reasoning-only turns", { reasoning: "Let me think." }, 33],
    ["empty responses", {}, 3]
  ] as const)("ends a run of %s as partial", async (reason, turn, after) => {
    await expectStopped(times(turn, TURN_CAP), after, reason);
  });
});

describe("sub-agent — a turn the output limit ended before any output", () => {
  const nothing: Turn = { finish: "length" };

  it("is reported to the parent as cut, not as empty", async () => {
    await expectStopped(
      times(nothing, TURN_CAP),
      3,
      "turns cut at the output limit before any output"
    );
    await expectStopped(times({}, TURN_CAP), 3, "empty responses");
  });

  it("lets a run that then acts finish", async () => {
    await expectFinished([nothing, nothing, read]);
  });
});
