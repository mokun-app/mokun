import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  ScriptedGateway,
  contentChunk,
  createLoopRecorder,
  finishChunk,
  toolCallChunk
} from "../../loop-scenarios/scripted-gateway.js";
import type { ScriptedTurn } from "../../loop-scenarios/scripted-gateway.js";
import { AgentOrchestrator } from "../../orchestrator.js";

const FOLLOWUPS = { suggestions: ["Show the second option", "Compare both"] };

/** One model call that writes `text` and then calls the tools — text and calls in the SAME message. */
function answerWithCalls(
  text: string,
  calls: Array<{ name: string; arguments: unknown; id: string }>
): ScriptedTurn {
  return {
    chunks: [
      ...(text ? [contentChunk(text)] : []),
      ...calls.map((call, index) => toolCallChunk(call, index)),
      finishChunk("tool_calls")
    ]
  };
}

async function run(script: ScriptedTurn[], extraTools: string[] = []) {
  const workspaceRoot = await makeTempDir("mokun-turn-closing-");
  const gateway = new ScriptedGateway(script);
  const recorder = createLoopRecorder();
  const executed: string[] = [];
  const names = ["suggest_followups", "lookup", ...extraTools];
  const orchestrator = new AgentOrchestrator({
    systemPrompt: "system",
    maxTurns: 6,
    gateway,
    workspaceRoot,
    modelForRole: async (role: string) => ({
      role,
      modelId: "qwen3.6-35b-a3b",
      source: "default" as const
    }),
    responseMode: "chat" as const,
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    traceRecorder: recorder.traceRecorder,
    tools: names.map((name) => ({
      name,
      description: name,
      execute: async () => {
        executed.push(name);
        return name === "suggest_followups"
          ? JSON.stringify({ success: true, note: "Shown to the user as follow-up chips." })
          : "ok";
      }
    }))
  } as never);
  recorder.attach(orchestrator.eventEmitter);
  const answer = await orchestrator.execute("Which option fits?", undefined, "main");
  return { answer, gateway, recorder, executed, orchestrator };
}

describe("a batch of presentation-only calls closes the turn", () => {
  it("answer text + suggest_followups completes after exactly one model call", async () => {
    const { answer, gateway, executed, recorder } = await run([
      answerWithCalls("Option B fits best.", [
        { name: "suggest_followups", arguments: FOLLOWUPS, id: "call_chips" }
      ])
    ]);

    expect(gateway.turnsServed).toBe(1);
    expect(executed).toEqual(["suggest_followups"]);
    expect(answer).toContain("Option B fits best.");
    // The text reached the client once (the tool turn's commit); finalization did not commit it again.
    const ended = recorder.ofSource("agent").filter((event) => event.type === "turn_ended");
    expect(ended).toHaveLength(1);
    expect(ended[0]?.content).toBe("Option B fits best.");
    // The turn ended through the completion funnel, not a second exit path.
    expect(
      recorder
        .ofSource("trace")
        .some(
          (event) =>
            event.type === "state_transition" &&
            String(event.reason).startsWith("verification_evidence:")
        )
    ).toBe(true);
  });

  it("keeps the answer in history after the tool result for the next submit", async () => {
    const { orchestrator } = await run([
      answerWithCalls("Option B fits best.", [
        { name: "suggest_followups", arguments: FOLLOWUPS, id: "call_chips" }
      ])
    ]);

    const history = orchestrator.getHistory();
    const roles = history.map((message) => message.role);
    expect(roles.slice(-3)).toEqual(["assistant", "tool", "assistant"]);
    expect(history.at(-1)?.content).toBe("Option B fits best.");
    expect(history.filter((message) => message.content === "Option B fits best.")).toHaveLength(1);
  });

  it("suggest_followups alone (empty text) still costs one more model call", async () => {
    const { answer, gateway } = await run([
      answerWithCalls("", [{ name: "suggest_followups", arguments: FOLLOWUPS, id: "call_chips" }]),
      { content: "Option B fits best." }
    ]);

    expect(gateway.turnsServed).toBe(2);
    expect(answer).toContain("Option B fits best.");
  });

  it("a mixed batch keeps the loop going", async () => {
    const { gateway } = await run([
      answerWithCalls("Let me check.", [
        { name: "lookup", arguments: { q: "x" }, id: "call_lookup" },
        { name: "suggest_followups", arguments: FOLLOWUPS, id: "call_chips" }
      ]),
      { content: "Done." }
    ]);

    expect(gateway.turnsServed).toBe(2);
  });
});
