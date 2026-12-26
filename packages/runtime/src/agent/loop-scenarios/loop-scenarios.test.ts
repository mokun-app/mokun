/**
 * Loop scenarios 1–4 + stream-recording tap round-trip
 * (docs/tracker/implementation/PR-03-scripted-gateway.md; design §15.5-PR1 / §16.3).
 *
 * Assertions are event sequences and end state — never answer transcripts.
 */
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { createLoopRecorder, ScriptedGateway, type ScriptedTurn } from "./scripted-gateway.js";
import {
  wrapGatewayWithStreamRecording,
  type StreamRecordingLine
} from "./stream-recording-tap.js";
import { makeTempDir } from "@mokun/core/test-support";

const BIG_RESULT = Array.from(
  { length: 500 },
  (_, i) =>
    `export const record${i} = { id: ${i}, name: "widget-${i}", state: "pending", weight: ${(i * 7) % 101} };`
).join("\n");

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function tempWorkspace(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  tmpDirs.push(dir);
  return dir;
}

function baseConfig(overrides: Record<string, unknown>) {
  return {
    systemPrompt: "system",
    maxTurns: 20,
    modelForRole: async (role: string) => ({
      role,
      modelId: "main-model",
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    ...overrides
  };
}

describe("loop scenarios (PR 3)", () => {
  it("1 — deliver-with-writes: verifying (qa_gate) before run_finish, run completed", async () => {
    const workspaceRoot = await tempWorkspace("mokun-sc1-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    const recorder = createLoopRecorder();
    const executed: string[] = [];

    const gateway = new ScriptedGateway([
      {
        toolCalls: [
          {
            name: "workspace_create",
            arguments: {
              path: "src/hello.ts",
              content: "export const hello = 'world';\n"
            }
          }
        ]
      },
      { content: "Done — wrote src/hello.ts." }
    ]);

    const orchestrator = new AgentOrchestrator(
      baseConfig({
        gateway,
        workspaceRoot,
        traceRecorder: recorder.traceRecorder,
        // Product default: code-mode writes run the completion gates (structural
        // yield → verifying/qa_gate); a one-file change is below the `major`
        // final-verify tier.
        finalQaGateMode: "proportional",
        tools: [
          {
            name: "workspace_create",
            description: "create file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string; content: string };
              executed.push(args.path);
              await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
              return JSON.stringify({ success: true, path: args.path });
            }
          }
        ]
      }) as never
    );
    recorder.attach(orchestrator.eventEmitter);

    await orchestrator.execute("Create src/hello.ts with a hello export.", undefined, "main");

    expect(executed).toEqual(["src/hello.ts"]);

    // Today's loop emits the UI `turn_ended` before QA (so the answer is visible
    // while gates run). The A2 golden is that the verify tier still fires on the
    // deliver path and settles the run — asserted against `run_finish`, not the
    // early UI event. (PR 4 hardens this into the evidence-token assertion.)
    const verifyingIdx = recorder.indexOf(
      (e) =>
        e.source === "trace" &&
        e.type === "state_transition" &&
        e.to === "verifying" &&
        (e.reason === "qa_gate" || e.reason === "fidelity_gate")
    );
    const runFinishIdx = recorder.indexOf((e) => e.source === "trace" && e.type === "run_finish");

    expect(verifyingIdx, "expected verifying/qa_gate transition").toBeGreaterThan(-1);
    expect(runFinishIdx, "expected run_finish").toBeGreaterThan(-1);
    expect(verifyingIdx).toBeLessThan(runFinishIdx);

    const evidence = recorder.events.find(
      (e) =>
        e.source === "trace" &&
        e.type === "state_transition" &&
        typeof e.reason === "string" &&
        String(e.reason).startsWith("verification_evidence:")
    );
    expect(evidence?.reason).toBe("verification_evidence:gates_ran");

    const runFinish = recorder.events[runFinishIdx]!;
    expect(runFinish.outcome).toBe("completed");
  }, 60_000);

  it("2 — cancel between stream end and tool batch: no write, not completed", async () => {
    const workspaceRoot = await tempWorkspace("mokun-sc2-");
    const recorder = createLoopRecorder();
    const executed: string[] = [];
    const orchestratorRef: { current?: AgentOrchestrator } = {};

    const gateway = new ScriptedGateway([
      {
        toolCalls: [
          {
            name: "workspace_create",
            arguments: {
              path: "should-not-exist.ts",
              content: "export const nope = true;\n"
            }
          }
        ],
        afterStream: () => {
          orchestratorRef.current!.cancel();
        }
      }
    ]);

    orchestratorRef.current = new AgentOrchestrator(
      baseConfig({
        gateway,
        workspaceRoot,
        traceRecorder: recorder.traceRecorder,
        finalQaGateMode: "off",
        tools: [
          {
            name: "workspace_create",
            description: "create file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string; content: string };
              executed.push(args.path);
              await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
              return JSON.stringify({ success: true, path: args.path });
            }
          }
        ]
      }) as never
    );
    const orchestrator = orchestratorRef.current;
    recorder.attach(orchestrator.eventEmitter);

    await orchestrator.execute("Create should-not-exist.ts", undefined, "main");

    expect(executed).toEqual([]);
    await expect(access(path.join(workspaceRoot, "should-not-exist.ts"))).rejects.toThrow();

    const runFinish = recorder.events.find((e) => e.source === "trace" && e.type === "run_finish");
    expect(runFinish?.outcome).toBe("cancelled");
    expect(runFinish?.outcome).not.toBe("completed");
  }, 30_000);

  it("3 — fully-refused batch ×3: executor never runs, 4th turn served, completed", async () => {
    const workspaceRoot = await tempWorkspace("mokun-sc3-");
    await writeFile(
      path.join(workspaceRoot, "existing.ts"),
      "export const alreadyHere = 1;\n".repeat(500),
      "utf8"
    );

    const recorder = createLoopRecorder();
    const executed: string[] = [];

    const refusedCreates: ScriptedTurn[] = [1, 2, 3].map((n) => ({
      toolCalls: [
        {
          name: "workspace_create",
          arguments: {
            path: "existing.ts",
            content: "",
            attempt: n
          }
        }
      ]
    }));

    const gateway = new ScriptedGateway([
      ...refusedCreates,
      { content: "Stopped retrying create; the file already exists." }
    ]);

    const orchestrator = new AgentOrchestrator(
      baseConfig({
        gateway,
        workspaceRoot,
        traceRecorder: recorder.traceRecorder,
        finalQaGateMode: "off",
        tools: [
          {
            name: "workspace_create",
            description: "create file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string; content: string };
              executed.push(args.path);
              await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
              return JSON.stringify({ success: true, path: args.path });
            }
          }
        ]
      }) as never
    );
    recorder.attach(orchestrator.eventEmitter);

    const output = await orchestrator.execute("Rewrite existing.ts", undefined, "main");

    expect(executed).toEqual([]);
    expect(gateway.turnsServed).toBe(4);
    expect(output).toContain("Stopped retrying create");

    const history = JSON.stringify(orchestrator.getHistory());
    expect(history).toContain("workspace_create_existing");

    const runFinish = recorder.events.find((e) => e.source === "trace" && e.type === "run_finish");
    expect(runFinish?.outcome).toBe("completed");
  }, 30_000);

  it("4 — compaction with in-band dialect: one catalog post-compaction, no native tools", async () => {
    const workspaceRoot = await tempWorkspace("mokun-sc4-");
    const recorder = createLoopRecorder();
    const READS = 10;

    const script: ScriptedTurn[] = [
      // Rung 1: unrepairable native tool JSON → dialect escalation.
      {
        chunks: [
          {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "broken",
                      type: "function",
                      function: { name: "workspace_read", arguments: "{ this is not json" }
                    }
                  ]
                } as never,
                finish_reason: null
              }
            ]
          },
          { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }
        ]
      }
    ];

    for (let i = 0; i < READS; i++) {
      script.push({
        content: `<tool_call>\n{"name": "workspace_read", "arguments": {"path": "src/big-${i}.ts"}}\n</tool_call>`
      });
    }
    script.push({ content: "Read everything." });

    // Every compaction writes a model bridge (D16); answer those utility turns
    // outside the script so the scenario still counts only model turns.
    const gateway = new ScriptedGateway(script, (request) =>
      String(request.messages.at(-1)?.content ?? "").includes("[CONTEXT BRIDGE TURN]")
        ? "## Goal\n- Read every big file in src\n## Next Steps\n- Keep reading"
        : undefined
    );

    const orchestrator = new AgentOrchestrator(
      baseConfig({
        gateway,
        workspaceRoot,
        traceRecorder: recorder.traceRecorder,
        finalQaGateMode: "off",
        compactionThreshold: 4_000,
        getMaxPromptTokens: () => 4_000,
        maxTurns: READS + 5,
        modelForRole: async (role: string) => ({
          role,
          modelId: "qwen3-32b",
          source: "default" as const
        }),
        tools: [
          {
            name: "workspace_read",
            description: "read",
            execute: async () => BIG_RESULT
          }
        ]
      }) as never
    );
    recorder.attach(orchestrator.eventEmitter);

    await orchestrator.execute("Read every big file in src", undefined, "main");

    const compaction = recorder.events.find(
      (e) =>
        e.source === "trace" &&
        e.type === "state_transition" &&
        typeof e.reason === "string" &&
        String(e.reason).startsWith("context_removed:")
    );
    expect(compaction, "expected compaction/retention/fold trace").toBeTruthy();

    // First request after a context_removed event that still carries the dialect.
    const dialectRequests = gateway.requests.filter(
      (req) =>
        req.tools === undefined &&
        req.messages.some((m) => String(m.content ?? "").includes("## Available tools"))
    );
    expect(dialectRequests.length).toBeGreaterThan(0);

    // Post-compaction: find a dialect request that appears after compaction fired.
    // Compaction happens mid-assemble; the next served request must still be unique.
    const postCompaction = dialectRequests[dialectRequests.length - 1]!;
    const catalogHits = postCompaction.messages.filter((m) =>
      String(m.content ?? "").includes("## Available tools")
    );
    expect(catalogHits.length).toBe(1);
    expect(postCompaction.tools).toBeUndefined();
  }, 60_000);
});

describe("stream-recording tap (PR 3 Part D)", () => {
  it("round-trips chunk-for-chunk with monotonic turn/seq", async () => {
    const workspaceRoot = await tempWorkspace("mokun-tap-");
    const filePath = path.join(workspaceRoot, "recording.jsonl");

    const inner = new ScriptedGateway([
      { content: "first" },
      {
        toolCalls: [{ name: "workspace_ls", arguments: {} }]
      }
    ]);
    const gateway = wrapGatewayWithStreamRecording(inner, filePath, workspaceRoot);

    const seen: unknown[] = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "tap-model",
      messages: [{ role: "user", content: "a" }]
    })) {
      seen.push(chunk);
    }
    for await (const chunk of gateway.streamChatCompletion({
      model: "tap-model",
      messages: [{ role: "user", content: "b" }]
    })) {
      seen.push(chunk);
    }

    const raw = await readFile(filePath, "utf8");
    const lines = raw
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as StreamRecordingLine);

    expect(lines[0]).toMatchObject({ kind: "turn_start", turn: 1, model: "tap-model" });
    const turn1Chunks = lines.filter((l) => l.kind === "chunk" && l.turn === 1);
    const turn2Chunks = lines.filter((l) => l.kind === "chunk" && l.turn === 2);
    expect(turn1Chunks.length).toBeGreaterThan(0);
    expect(turn2Chunks.length).toBeGreaterThan(0);

    // Monotonic seq within each turn.
    for (const turnChunks of [turn1Chunks, turn2Chunks]) {
      const seqs = turnChunks.map((c) => (c as { seq: number }).seq);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
      expect(seqs[0]).toBe(1);
      expect(seqs.at(-1)).toBe(seqs.length);
    }

    // Chunk payloads match what the caller observed, in order.
    const recordedChunks = lines.filter((l) => l.kind === "chunk").map((l) => l.chunk);
    expect(recordedChunks).toEqual(seen);

    expect(lines.some((l) => l.kind === "turn_end" && l.turn === 1)).toBe(true);
    expect(lines.some((l) => l.kind === "turn_end" && l.turn === 2)).toBe(true);
  });
});
