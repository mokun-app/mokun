import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import { beforeEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import { contentChunk, finishChunk, toolCallChunk } from "../../loop-scenarios/scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";
import { isContextBridgeMessage } from "../../turn/history/history-manager-types.js";
import { resetTokenEstimateCalibration } from "../../../models/token-calibration.js";
import { countTokens } from "../../../utils/tokenizer.js";

const SERVED_WINDOW = 40_000;
/** What the server counted for the first request — far above the local estimate. */
const PROVIDER_PROMPT_TOKENS = 30_000;
const HEADROOM = 2_048;

describe("completion budget against the served window", () => {
  it("never asks past the window the last provider-reported prompt leaves", async () => {
    const requests: Array<{ messages: ProviderMessage[]; max_tokens?: number }> = [];
    let turn = 0;
    const gateway = {
      async *streamChatCompletion(
        request: { messages: ProviderMessage[]; max_tokens?: number },
        telemetry?: { onPromptTokens?: (count: number) => void }
      ) {
        requests.push(request);
        turn += 1;
        if (turn === 1) {
          telemetry?.onPromptTokens?.(PROVIDER_PROMPT_TOKENS);
          yield toolCallChunk({ id: "c1", name: "lookup", arguments: { q: "x" } });
          yield finishChunk("tool_calls");
          return;
        }
        yield contentChunk("done");
        yield finishChunk("stop");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: await makeTempDir("mokun-completion-budget-"),
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      maxTurns: 4,
      modelForRole: async (role: string) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default" as const
      }),
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      getServedContextTokens: () => SERVED_WINDOW,
      tools: [
        {
          name: "lookup",
          description: "Look something up.",
          parameters: { type: "object", properties: { q: { type: "string" } } },
          execute: async () => JSON.stringify({ ok: true })
        }
      ]
    } as never);

    await orchestrator.execute("look it up", undefined, "main");
    const main = requests.filter((request) => request.max_tokens !== 900);
    expect(main.length).toBeGreaterThanOrEqual(2);
    // Before any provider count the tiny estimate leaves most of the window.
    expect(main[0]!.max_tokens!).toBeGreaterThan(SERVED_WINDOW - PROVIDER_PROMPT_TOKENS);
    // After it, the provider's count is the floor: prompt + max_tokens fits.
    expect(main[1]!.max_tokens!).toBeLessThanOrEqual(
      SERVED_WINDOW - PROVIDER_PROMPT_TOKENS - HEADROOM
    );
  }, 30_000);
});

const TIGHT_WINDOW = 20_000;
/** Inside `window - headroom .. window`: the request fits, with no room for a reply. */
const BAND_PROMPT_TOKENS = 19_000;
const OVER_WINDOW_PROMPT_TOKENS = 25_000;
const MIN_USEFUL_REPLY = 1_024;
const BRIDGE_SIDE_CALL_MAX_TOKENS = 900;

type Sent = { messages: ProviderMessage[]; max_tokens?: number; tool_choice?: string };

/**
 * A tool loop on a window whose configured prompt budget equals the window, so
 * prompt pressure alone never fires. `reportedPromptTokens[n]` is what the
 * server counts for the n-th main request (the provider-reported floor the
 * next assemble sees).
 */
async function runTightWindowLoop(options: {
  toolTurns: number;
  reportedPromptTokens: Record<number, number>;
  /** The server reports nothing: only the local estimate measures the prompt. */
  silentServer?: boolean;
  /** Earlier submits of the conversation, each answered with a short reply. */
  priorSubmits?: string[];
  /** The message of the submit under test. */
  message?: string;
  /** Arms the one-shot `tool_choice: required` flag while this main turn's tool runs. */
  armForceAtTurn?: number;
}) {
  const sent: Sent[] = [];
  let mainTurn = 0;
  let priorPhase = (options.priorSubmits ?? []).length > 0;
  const gateway = {
    async *streamChatCompletion(
      request: Sent,
      telemetry?: { onPromptTokens?: (count: number) => void }
    ) {
      sent.push(request);
      if (request.max_tokens === BRIDGE_SIDE_CALL_MAX_TOKENS) {
        yield contentChunk("Goal: look things up. Done: several lookups. Next: answer.");
        yield finishChunk("stop");
        return;
      }
      if (priorPhase) {
        yield contentChunk("Noted.");
        yield finishChunk("stop");
        return;
      }
      const turn = mainTurn++;
      if (!options.silentServer) {
        telemetry?.onPromptTokens?.(options.reportedPromptTokens[turn] ?? 400);
      }
      if (turn < options.toolTurns) {
        yield toolCallChunk({ id: `c${turn}`, name: "lookup", arguments: { q: `topic ${turn}` } });
        yield finishChunk("tool_calls");
        return;
      }
      yield contentChunk("All lookups are done.");
      yield finishChunk("stop");
    }
  };
  let toolRuns = 0;
  const orchestrator: AgentOrchestrator = new AgentOrchestrator({
    workspaceRoot: await makeTempDir("mokun-completion-room-"),
    gateway: gateway as unknown as ProviderGateway,
    systemPrompt: "system",
    maxTurns: options.toolTurns + 4,
    modelForRole: async (role: string) => ({
      role,
      modelId: "qwen3.6-35b-a3b",
      source: "default" as const
    }),
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    getServedContextTokens: () => TIGHT_WINDOW,
    getMaxPromptTokens: () => TIGHT_WINDOW,
    tools: [
      {
        name: "lookup",
        description: "Look something up.",
        parameters: { type: "object", properties: { q: { type: "string" } } },
        execute: async () => {
          if (toolRuns++ === options.armForceAtTurn) {
            const host = orchestrator as unknown as {
              run: { activeLoopCtx: { steering: { requireToolChoiceNextTurn(): void } } };
            };
            host.run.activeLoopCtx.steering.requireToolChoiceNextTurn();
          }
          return JSON.stringify({ ok: true });
        }
      }
    ]
  } as never);
  const refreshes: string[] = [];
  (
    orchestrator as unknown as {
      refreshToolsForContext: (input: { reason: string }) => Promise<boolean>;
    }
  ).refreshToolsForContext = async ({ reason }) => {
    refreshes.push(reason);
    return true;
  };
  for (const prior of options.priorSubmits ?? []) {
    await orchestrator.execute(prior, undefined, "main");
  }
  priorPhase = false;
  const underTest = sent.length;
  const output = await orchestrator.execute(
    options.message ?? "look the topics up",
    undefined,
    "main"
  );
  const main = sent
    .slice(underTest)
    .filter((request) => request.max_tokens !== BRIDGE_SIDE_CALL_MAX_TOKENS);
  // The 20k window is too small for an append-turn bridge, so compaction shows
  // as a bridge message in a later request rather than as a side call.
  const bridged = main.some((request) => request.messages.some(isContextBridgeMessage));
  return { output, main, bridged, refreshes };
}

/** Tokenizable report-like text of about `tokens` tokens (the local estimate's own count). */
function textOfTokens(tokens: number, label: string): string {
  const rows: string[] = [];
  for (let i = 0, total = 0; total < tokens; i++) {
    const row = `${label} row ${i}: widget-${i} pending weight ${(i * 7) % 101} owner team-${i % 13}`;
    rows.push(row);
    total += countTokens(`${row}\n`);
  }
  return rows.join("\n");
}

describe("a one-shot required tool_choice on a turn that also compacts", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
  });

  it("survives the post-compaction surface refresh and is consumed after that turn", async () => {
    const { main, bridged, refreshes } = await runTightWindowLoop({
      toolTurns: 8,
      reportedPromptTokens: { 5: BAND_PROMPT_TOKENS },
      armForceAtTurn: 5
    });
    expect(bridged).toBe(true);
    expect(refreshes.length).toBeGreaterThan(0);
    const choices = main.map((request) => request.tool_choice);
    expect(choices.filter((choice) => choice === "required")).toHaveLength(1);
    expect(choices[6]).toBe("required");
    expect(choices[7]).toBe("auto");
  }, 30_000);
});

describe("a prompt that leaves no useful completion room", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
  });

  it("compacts a request that fits the window but leaves under the reply floor", async () => {
    const { main, bridged } = await runTightWindowLoop({
      toolTurns: 7,
      reportedPromptTokens: { 5: BAND_PROMPT_TOKENS }
    });
    expect(bridged).toBe(true);
    expect(main.length).toBeGreaterThan(6);
    for (const request of main) {
      expect(request.max_tokens!).toBeGreaterThanOrEqual(MIN_USEFUL_REPLY);
    }
  }, 30_000);

  it("compacts a prompt above the window instead of sending it", async () => {
    const { main, bridged } = await runTightWindowLoop({
      toolTurns: 7,
      reportedPromptTokens: { 5: OVER_WINDOW_PROMPT_TOKENS }
    });
    expect(bridged).toBe(true);
    for (const request of main) {
      expect(request.max_tokens!).toBeGreaterThanOrEqual(MIN_USEFUL_REPLY);
    }
  }, 30_000);

  it("falls back to the hard cut when the bridge frees nothing, and sends without a stop", async () => {
    // Too few messages to bridge; the one fat earlier submit is what the cut shrinks.
    const earlier = textOfTokens(9_000, "alpha");
    const latest = textOfTokens(9_400, "beta");
    const { output, main, bridged } = await runTightWindowLoop({
      toolTurns: 1,
      reportedPromptTokens: {},
      silentServer: true,
      priorSubmits: [earlier],
      message: latest
    });
    expect(bridged).toBe(false);
    expect(output).not.toContain("context-window exhaustion");
    expect(output).toContain("All lookups are done.");
    expect(main).toHaveLength(2);
    for (const request of main) {
      expect(request.max_tokens!).toBeGreaterThanOrEqual(MIN_USEFUL_REPLY);
      expect(request.messages.some((m) => String(m.content).includes(earlier))).toBe(false);
      expect(request.messages.some((m) => String(m.content).includes(latest))).toBe(true);
    }
  }, 30_000);

  it("fails as a window too small, with no one-token request, only when the bridge and the cut both free nothing", async () => {
    // Too few messages to bridge and nothing for the cut to shrink.
    await expect(
      runTightWindowLoop({ toolTurns: 2, reportedPromptTokens: { 0: BAND_PROMPT_TOKENS } })
    ).rejects.toBeInstanceOf(ContextWindowTooSmallError);
  }, 30_000);

  it("leaves a normal prompt alone", async () => {
    const { output, main, bridged } = await runTightWindowLoop({
      toolTurns: 3,
      reportedPromptTokens: { 1: 6_000 }
    });
    expect(bridged).toBe(false);
    expect(output).toContain("All lookups are done.");
    expect(main).toHaveLength(4);
    expect(main[3]!.max_tokens!).toBeGreaterThan(MIN_USEFUL_REPLY);
  }, 30_000);
});
