/**
 * Loop scenario: a chat reasoning spiral.
 *
 * 2026-10-06 eval (chat surface, Word deliverable): the model repeated the
 * same planning paragraph in its reasoning until the 32k output cap — 155k and
 * 181k chars in two requests, 7+ minutes each — because the reasoning
 * repetition cut only ran on the code surface. Both surfaces now cut, and the
 * cut goes through the shared bounded `stream_repetition` recovery.
 *
 * Assertions are event sequences and end state — never answer transcripts.
 */
import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools.js";
import {
  createLoopRecorder,
  finishChunk,
  ScriptedGateway,
  type ScriptedTurn
} from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const SPIRAL = `${"I'm ready to write out the full document now. I'll structure it with a title page, a table of contents and six sections. ".repeat(3)}\n\n`;

function reasoningChunk(text: string) {
  return {
    choices: [{ index: 0, delta: { reasoning_content: text } as never, finish_reason: null }]
  };
}

async function runChat(script: ScriptedTurn[], responseMode: "chat" | "code") {
  const workspaceRoot = await makeTempDir("mokun-sc-reasoning-spiral-");
  const recorder = createLoopRecorder();
  const gateway = new ScriptedGateway(script);
  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 10,
    modelForRole: async (role: string) => ({
      role,
      modelId: "local/Qwen3.6-35B-A3B-Q8_0",
      source: "default" as const
    }),
    responseMode,
    enable_thinking: true,
    finalQaGateMode: "off" as const,
    gateway,
    workspaceRoot,
    getWorkspaceSummary: () =>
      responseMode === "chat"
        ? `${CHAT_SURFACE_SENTINEL}\nroot: ${workspaceRoot}`
        : `root: ${workspaceRoot}`,
    traceRecorder: recorder.traceRecorder,
    tools: []
  } as never);
  recorder.attach(orchestrator.eventEmitter);
  await orchestrator.execute("Schreib mir eine kurze Hausarbeit.", undefined, "main");
  return { gateway, recorder };
}

/** A short phrase with no paragraph break — paragraph fingerprints never see it (live eval G2-t2). */
const PHRASE_SPIRAL = "Building the chart layout... ".repeat(40);

describe("loop scenario — reasoning spiral", () => {
  for (const responseMode of ["chat", "code"] as const) {
    it(`${responseMode}: cuts a short-phrase spiral without paragraph breaks`, async () => {
      const { gateway, recorder } = await runChat(
        [
          {
            chunks: [
              reasoningChunk(PHRASE_SPIRAL),
              reasoningChunk(PHRASE_SPIRAL),
              reasoningChunk(PHRASE_SPIRAL),
              finishChunk("stop")
            ]
          },
          { content: "Hier ist das Dashboard." }
        ],
        responseMode
      );
      const recoveries = recorder
        .ofSource("trace")
        .filter((event) => event.type === "recovery")
        .map((event) => event.event as { budgetKey: string; allowed: boolean });
      expect(recoveries).toContainEqual(
        expect.objectContaining({ budgetKey: "stream_repetition", allowed: true })
      );
      expect(gateway.requests.length).toBe(2);
    }, 30_000);
  }

  for (const responseMode of ["chat", "code"] as const) {
    it(`${responseMode}: cuts the spiral, retries on the stream_repetition budget, and completes`, async () => {
      const { gateway, recorder } = await runChat(
        [
          {
            chunks: [
              reasoningChunk(SPIRAL),
              reasoningChunk(SPIRAL),
              reasoningChunk(SPIRAL),
              reasoningChunk(SPIRAL),
              finishChunk("stop")
            ]
          },
          { content: "Hier ist die Hausarbeit." }
        ],
        responseMode
      );
      const trace = recorder.ofSource("trace");
      const recoveries = trace
        .filter((event) => event.type === "recovery")
        .map((event) => event.event as { budgetKey: string; allowed: boolean });
      expect(recoveries).toContainEqual(
        expect.objectContaining({ budgetKey: "stream_repetition", allowed: true })
      );
      expect(gateway.requests.length).toBe(2);
      expect(trace.some((event) => event.type === "run_finish" && event.outcome === "failed")).toBe(
        false
      );
    }, 30_000);
  }
});
