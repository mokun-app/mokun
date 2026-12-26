/**
 * A dry run through the real loop: the middleware answers writes in the tool's
 * place, and the loop takes each preview for a successful call that changed
 * nothing on disk.
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { createDryRunMiddleware, type DryRunSession } from "../agent-runs/dry-run.js";
import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";
import {
  contentChunk,
  createLoopRecorder,
  finishChunk,
  ScriptedGateway,
  toolCallChunk,
  type ScriptedTurn
} from "./scripted-gateway.js";

const PARAMETERS = {
  type: "object",
  properties: { path: { type: "string" }, content: { type: "string" } },
  additionalProperties: false
};

const ANSWER: ScriptedTurn = { content: "Preview finished: the files would be written." };
const write = (index: number): ScriptedTurn => ({
  toolCalls: [{ name: "workspace_create", arguments: { path: `f${index}.txt`, content: "x" } }]
});
const writes = Array.from({ length: 20 }, (_, index) => write(index));
const read = (index: number): ScriptedTurn => ({
  toolCalls: [{ name: "workspace_read", arguments: { path: `a${index}.txt` } }]
});
const failedRead: ScriptedTurn = {
  toolCalls: [{ name: "workspace_read", arguments: { path: "missing.txt" } }]
};

function dryRunSession(root: string): DryRunSession {
  return {
    workspaceRoot: root,
    grants: [],
    mcpServerIdOf: () => undefined,
    askMcp: async () => "skip",
    onCall: () => {}
  };
}

/** A permission chain that answers every write itself. */
const denyWrites: ToolMiddleware = (next) => async (call) =>
  call.function.name === "workspace_create" ? "Held for later." : next(call);

async function run(script: ScriptedTurn[], mode: "preview" | "deny") {
  const workspaceRoot = await makeTempDir("mokun-dry-run-loop-");
  await writeFile(path.join(workspaceRoot, "notes.txt"), "text\n");
  const session = dryRunSession(workspaceRoot);
  const recorder = createLoopRecorder();
  const gateway = new ScriptedGateway(script);
  const executed: string[] = [];
  const tool = (name: string) => ({
    name,
    description: name,
    parameters: PARAMETERS,
    execute: async (raw: string) => {
      executed.push(name);
      const file = (JSON.parse(raw) as { path?: string }).path ?? "";
      return file.startsWith("missing")
        ? JSON.stringify({ success: false, error: "not found" })
        : JSON.stringify({ success: true, path: file, content: "text" });
    }
  });
  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 80,
    modelForRole: async (role: string) => ({ role, modelId: "main-model", source: "default" }),
    responseMode: "code",
    enable_thinking: false,
    finalQaGateMode: "off",
    gateway,
    workspaceRoot,
    traceRecorder: recorder.traceRecorder,
    middlewares: [mode === "preview" ? createDryRunMiddleware(() => session) : denyWrites],
    tools: ["workspace_create", "workspace_read", "mcp_board_post", "workspace_verify_project"].map(
      tool
    )
  } as never);
  await orchestrator.execute("Create the files.", undefined, "main");
  const history = JSON.stringify(gateway.requests.at(-1)?.messages);
  const rows = (type: string) => recorder.events.filter((event) => event.type === type);
  return {
    requests: gateway.requests.length,
    executed,
    history,
    recoveries: rows("recovery").map((row) => (row.event as { causeCode: string }).causeCode),
    checks: rows("verification_check")
  };
}

async function expectFinished(script: ScriptedTurn[]) {
  const result = await run([...script, ANSWER], "preview");
  expect(result.requests).toBe(script.length + 1);
  expect(result.recoveries).toEqual([]);
  return result;
}

describe("loop — a previewed call is a success that changed nothing", () => {
  it("lets a dry run of writes finish", async () => {
    const result = await expectFinished(writes);
    expect(result.executed).toEqual([]);
  });

  it("lets a dry run of writes between reads finish", async () => {
    await expectFinished(writes.flatMap((turn, index) => [turn, read(index)]));
  });

  it("books no written file and arms no verification", async () => {
    const result = await expectFinished([write(0), write(1)]);
    expect(result.history).not.toContain("WORKSPACE WRITE LEDGER");
    expect(result.checks).toEqual([]);
  });

  it("ends the streak of failed batches as a success does", async () => {
    await expectFinished([failedRead, write(0), failedRead, write(1), failedRead]);
  });

  it("counts a skipped MCP call the same way", async () => {
    const posts = Array.from({ length: 20 }, (_, index): ScriptedTurn => ({
      toolCalls: [{ name: "mcp_board_post", arguments: { content: `note ${index}` } }]
    }));
    const result = await expectFinished(posts);
    expect(result.executed).toEqual([]);
  });

  it("still stops an identical previewed write sent again and again", async () => {
    const result = await run([...Array<ScriptedTurn>(8).fill(write(0)), ANSWER], "preview");
    expect(result.recoveries).toContain("identical_tool_call_warn");
  });

  const look = (text: string, name: string, args: Record<string, unknown>): ScriptedTurn => ({
    chunks: [
      contentChunk(text),
      toolCallChunk({ name, arguments: args, id: `${name}-${JSON.stringify(args)}` }),
      finishChunk("tool_calls")
    ]
  });
  /** Read, edit, read again, with the same words around each step. */
  const editLoop = (edit: (index: number) => string) =>
    Array.from({ length: 5 }, (_, index) => [
      look(
        "Let me look at the current contents of the base module again before I make the next change to it.",
        "workspace_read",
        {
          path: "notes.txt"
        }
      ),
      look(
        "Now I will change the next line of the base module so that it matches the plan I described.",
        "workspace_create",
        {
          path: "base.txt",
          content: edit(index)
        }
      )
    ]).flat();

  it("starts the turn cycle over for each previewed edit", async () => {
    await expectFinished(editLoop((index) => `v${index}`));
  });

  it("does not for the same edit previewed again", async () => {
    const result = await run([...editLoop(() => "v1"), ANSWER], "preview");
    expect(result.recoveries).toContain("reasoning_tool_cycle");
  });

  it("still charges arguments the airlock refuses as a refused batch", async () => {
    const bad = (index: number): ScriptedTurn => ({
      toolCalls: [{ name: "workspace_read", arguments: { [`wrong${index}`]: 1 } }]
    });
    const script = Array.from({ length: 20 }, (_, index) => bad(index));
    const result = await run([...script, ANSWER], "preview");
    expect(result.executed).toEqual([]);
    expect(result.recoveries).toContain("execution_refused_batch");
    expect(result.requests).toBe(RECOVERY_BUDGETS.refusedBatch.limit + 1);
  });

  it("still charges a guard block", async () => {
    const outside = (index: number): ScriptedTurn => ({
      toolCalls: [{ name: "workspace_create", arguments: { path: `../out${index}`, content: "x" } }]
    });
    const script = Array.from({ length: 20 }, (_, index) => outside(index));
    const result = await run([...script, ANSWER], "preview");
    expect(result.recoveries).toContain("pre_guard_rejected_batch");
    expect(result.requests).toBe(RECOVERY_BUDGETS.refusedBatch.limit + 1);
  });

  it("still spends the refused-batch budget on a real refusal", async () => {
    const result = await run([...writes, ANSWER], "deny");
    expect(result.requests).toBe(RECOVERY_BUDGETS.refusedBatch.limit + 1);
    expect(result.recoveries).toContain("execution_refused_batch");
  });
});
