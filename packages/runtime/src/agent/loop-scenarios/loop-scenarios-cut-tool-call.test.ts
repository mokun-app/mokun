/**
 * Loop scenario: a tool call the output limit cut open.
 *
 * 2026-10-06 eval (chat, Qwen3.6 on Splash, `docx-hausarbeit-research`): the
 * server's runaway guard ended the output inside a `create_document` call with
 * `finish_reason: "length"` after 907 of 32,768 tokens. The arguments stopped
 * after `{"title":…,"theme":{…}` — no `blocks`, no closing brace. JSON repair
 * closed the object and the call ran. The tool answered "needs blocks", nothing
 * said the call had been cut, and the model spiraled. A cut call now never
 * runs. The retry carries a structured notice (did not run, send it in parts)
 * on the truncated-output budget, and a spent budget is a blocked soft-stop.
 *
 * Assertions are event sequences and end state — never answer transcripts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools.js";
import {
  createLoopRecorder,
  finishChunk,
  ScriptedGateway,
  toolCallChunk,
  type ScriptedTurn
} from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const CREATE_DOCUMENT_SCHEMA = {
  type: "object",
  properties: {
    mode: { type: "string", enum: ["create", "append", "patch"] },
    title: { type: "string" },
    path: { type: "string" },
    citationStyle: { type: "string" },
    theme: { type: "object", properties: { font: { type: "string" } } },
    blocks: { type: "array", items: { type: "object", properties: { type: { type: "string" } } } }
  }
};

/** The incident's shape: the call stopped after `theme`, before `blocks`. */
const CUT_ARGUMENTS =
  '{"title":"Hausarbeit","citationStyle":"din1505","theme":{"font":"Helvetica"}';

const COMPLETE_ARGUMENTS = {
  title: "Hausarbeit",
  blocks: [{ type: "heading", text: "Einleitung", level: 1 }]
};

const RUNAWAY = "tool call repeated a 64-token window 8 times";

/** Splash's RunawayGuard marker on the finishing chunk (fork 4157c74). */
function runawayFinishChunk() {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: "length", stop_reason: `runaway: ${RUNAWAY}` }]
  };
}

function cutTurn(
  options: { arguments?: string; completionTokens?: number; runaway?: boolean; name?: string } = {}
): ScriptedTurn {
  return {
    chunks: [
      toolCallChunk({
        id: "call_cut",
        name: options.name ?? "create_document",
        arguments: options.arguments ?? CUT_ARGUMENTS
      }),
      options.runaway ? runawayFinishChunk() : finishChunk("length")
    ],
    ...(options.completionTokens !== undefined
      ? { usage: { completionTokens: options.completionTokens } }
      : {})
  };
}

class HostedScriptedGateway extends ScriptedGateway {
  getEndpointUrl(): string {
    return "https://api.example.com/v1";
  }
}

async function runScenario(
  script: ScriptedTurn[],
  options: {
    responseMode?: "chat" | "code";
    hosted?: boolean;
    writeTool?: boolean;
    existingFile?: { path: string; content: string };
  } = {}
) {
  const responseMode = options.responseMode ?? "code";
  const workspaceRoot = await makeTempDir("mokun-sc-cut-call-");
  if (options.existingFile) {
    writeFileSync(
      path.join(workspaceRoot, options.existingFile.path),
      options.existingFile.content
    );
  }
  const recorder = createLoopRecorder();
  const executed: string[] = [];
  const gateway = options.hosted ? new HostedScriptedGateway(script) : new ScriptedGateway(script);
  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 20,
    modelForRole: async (role: string) => ({
      role,
      modelId: "local/Qwen3.6-35B-A3B-Q8_0",
      source: "default" as const
    }),
    responseMode,
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    gateway,
    workspaceRoot,
    getWorkspaceSummary: () =>
      responseMode === "chat"
        ? `${CHAT_SURFACE_SENTINEL}\nroot: ${workspaceRoot}`
        : `root: ${workspaceRoot}`,
    traceRecorder: recorder.traceRecorder,
    tools: [
      {
        name: "create_document",
        description: "Create a Word document from blocks.",
        parameters: CREATE_DOCUMENT_SCHEMA,
        execute: async (raw: string) => {
          executed.push(raw);
          return JSON.stringify({ success: true, path: "artifacts/documents/Hausarbeit.docx" });
        }
      },
      ...(options.writeTool
        ? [
            {
              name: "workspace_create",
              description: "Create a file.",
              parameters: {
                type: "object",
                properties: { path: { type: "string" }, content: { type: "string" } }
              },
              execute: async (raw: string) => {
                executed.push(raw);
                return JSON.stringify({ success: true });
              }
            }
          ]
        : [])
    ]
  } as never);
  recorder.attach(orchestrator.eventEmitter);
  await orchestrator.execute("Schreib eine Hausarbeit als Word-Datei.", undefined, "main");
  return { gateway, recorder, executed, orchestrator, workspaceRoot };
}

function recoveries(recorder: ReturnType<typeof createLoopRecorder>) {
  return recorder
    .ofSource("trace")
    .filter((e) => e.type === "recovery")
    .map(
      (e) => e.event as { budgetKey: string; causeCode: string; allowed: boolean; limit: number }
    );
}

describe("loop scenario — a tool call cut at the output limit", () => {
  for (const responseMode of ["chat", "code"] as const) {
    it(`${responseMode}: never runs the cut call; the retry says why and asks for parts`, async () => {
      const { gateway, recorder, executed } = await runScenario(
        [
          cutTurn({ completionTokens: 907 }),
          { toolCalls: [{ name: "create_document", arguments: COMPLETE_ARGUMENTS }] },
          { content: "Die Hausarbeit liegt als Word-Datei vor." }
        ],
        { responseMode }
      );
      expect(gateway.requests[0]!.tools).toBeDefined();

      // Only the complete call ran — the repaired cut arguments never did.
      expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE_ARGUMENTS]);
      expect(recoveries(recorder)).toEqual([
        expect.objectContaining({
          causeCode: "truncated_tool_call",
          budgetKey: "truncated_write:create_document",
          allowed: true,
          limit: 2
        })
      ]);
      const trace = recorder.ofSource("trace");
      expect(
        trace.some((e) => e.type === "turn_discarded" && e.code === "truncated_tool_call")
      ).toBe(true);
      expect(trace.some((e) => e.type === "run_finish" && e.outcome === "failed")).toBe(false);

      // The retry carries the structured notice: cut, did not run, send it in parts.
      const served = JSON.stringify(gateway.requests[1]!.messages);
      expect(served).toContain("[RECOVERY MODE: stream_retry]");
      expect(served).toContain(
        "Your `create_document` call was cut off before its arguments were complete, so it did not run"
      );
      expect(served).toContain(
        'with mode \\"append\\" and the `path` its result returns for the rest'
      );
      const limit = Number(gateway.requests[0]!.max_tokens).toLocaleString("en-US");
      expect(served).toContain(
        `The cut \`create_document\` call did not run: the server ended the output inside it after 907 of ${limit} allowed tokens`
      );
      expect(served).toContain("repeating the same text inside an argument");
    }, 30_000);
  }

  it("runs a call that closed before the cut, without a notice", async () => {
    const { gateway, recorder, executed } = await runScenario([
      {
        chunks: [
          toolCallChunk({
            id: "call_closed",
            name: "create_document",
            arguments: COMPLETE_ARGUMENTS
          }),
          finishChunk("length")
        ]
      },
      { content: "Fertig." }
    ]);
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE_ARGUMENTS]);
    expect(
      recoveries(recorder).filter((event) => event.causeCode === "truncated_tool_call")
    ).toEqual([]);
    expect(JSON.stringify(gateway.requests[1]!.messages)).not.toContain(
      "was cut off before its arguments"
    );
  }, 30_000);

  it("runs the complete calls of a batch and drops only the cut one", async () => {
    const { gateway, executed } = await runScenario([
      {
        chunks: [
          toolCallChunk(
            { id: "call_done", name: "create_document", arguments: COMPLETE_ARGUMENTS },
            0
          ),
          toolCallChunk({ id: "call_cut", name: "create_document", arguments: CUT_ARGUMENTS }, 1),
          finishChunk("length")
        ]
      },
      { content: "Fertig." }
    ]);
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE_ARGUMENTS]);
    expect(JSON.stringify(gateway.requests[1]!.messages)).toContain(
      "Your `create_document` call was cut off before its arguments were complete"
    );
  }, 30_000);

  it("ends a spent budget as a blocked soft-stop, never a run error", async () => {
    const { recorder, executed } = await runScenario([cutTurn(), cutTurn(), cutTurn()]);
    expect(executed).toEqual([]);
    expect(recoveries(recorder).map((event) => [event.budgetKey, event.allowed])).toEqual([
      ["truncated_write:create_document", true],
      ["truncated_write:create_document", true],
      ["truncated_write:create_document", false]
    ]);
    const finish = recorder.ofSource("trace").filter((e) => e.type === "run_finish");
    expect(finish.map((e) => e.outcome)).toEqual(["blocked"]);
  }, 30_000);

  // A non-loopback endpoint resolves the `hosted` serving class (resolveServingClass):
  // the cut call stays unrun and the transient stream_retry arms there too.
  it("hosted serving class: the cut call never runs either, and the notice arms", async () => {
    const { gateway, recorder, executed } = await runScenario(
      [
        cutTurn({ completionTokens: 907 }),
        { toolCalls: [{ name: "create_document", arguments: COMPLETE_ARGUMENTS }] },
        { content: "Fertig." }
      ],
      { hosted: true }
    );
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE_ARGUMENTS]);
    expect(recoveries(recorder)).toEqual([
      expect.objectContaining({ causeCode: "truncated_tool_call", allowed: true, limit: 2 })
    ]);
    const served = JSON.stringify(gateway.requests[1]!.messages);
    expect(served).toContain("[RECOVERY MODE: stream_retry]");
    expect(served).toContain('the rest with mode \\"append\\"');
    expect(served).toContain("The cut `create_document` call did not run");
  }, 30_000);

  it("a server runaway cut: the call never runs and the retry names the server's reason", async () => {
    const { gateway, recorder, executed } = await runScenario([
      cutTurn({ completionTokens: 907, runaway: true }),
      { toolCalls: [{ name: "create_document", arguments: COMPLETE_ARGUMENTS }] },
      { content: "Fertig." }
    ]);
    expect(executed.map((raw) => JSON.parse(raw))).toEqual([COMPLETE_ARGUMENTS]);
    expect(recoveries(recorder)).toEqual([
      expect.objectContaining({ causeCode: "truncated_tool_call", allowed: true })
    ]);
    const served = JSON.stringify(gateway.requests[1]!.messages);
    expect(served).toContain(`the server stopped it (${RUNAWAY})`);
    expect(served).not.toContain("allowed tokens");
  }, 30_000);

  it("a server runaway cut drops a cut write instead of landing its prefix", async () => {
    const { recorder, executed } = await runScenario(
      [
        cutTurn({
          name: "workspace_create",
          arguments: '{"path":"page.html","content":"<table><tr><td>1</td></tr><tr>',
          runaway: true
        }),
        { content: "Fertig." }
      ],
      { writeTool: true }
    );
    expect(executed).toEqual([]);
    expect(recoveries(recorder)).toEqual([
      expect.objectContaining({ causeCode: "truncated_tool_call", allowed: true })
    ]);
  }, 30_000);

  it("a cut create over an existing file never runs; the retry says the file is unchanged", async () => {
    const page = `<!doctype html><html><body>${"<section>Kapitel</section>".repeat(600)}</body></html>`;
    const { gateway, recorder, executed, workspaceRoot } = await runScenario(
      [
        cutTurn({
          name: "workspace_create",
          arguments: '{"path":"page.html","content":"<!doctype html><html><body><section>Neu'
        }),
        { content: "Fertig." }
      ],
      { writeTool: true, existingFile: { path: "page.html", content: page } }
    );
    expect(executed).toEqual([]);
    expect(readFileSync(path.join(workspaceRoot, "page.html"), "utf8")).toBe(page);
    expect(recoveries(recorder)).toEqual([
      expect.objectContaining({ causeCode: "truncated_write", allowed: true })
    ]);
    expect(JSON.stringify(gateway.requests[1]!.messages)).toContain(
      "did not run — the file is unchanged"
    );
  }, 30_000);
});
