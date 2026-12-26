import { ContextWindowTooSmallError } from "../../../provider/openai-error-mapping.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgentOrchestrator } from "../orchestrator.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import { contentChunk, finishChunk } from "../../loop-scenarios/scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";
import { resetTokenEstimateCalibration } from "../../../models/token-calibration.js";
import { countTokens } from "../../../utils/tokenizer.js";
import {
  getLearnedProviderContextLimit,
  resetLearnedProviderContextLimit
} from "../../turn/history/prompt-compaction-policy.js";
import {
  getLearnedProviderOutputCap,
  resetLearnedProviderOutputCap
} from "../../turn/provider-limits/provider-output-cap.js";
import { RunOutputState } from "../loop-turn/loop-turn-output-state.js";
import { retryAfterContextPressure } from "./stream-turn-context-pressure.js";
import type { OrchestratorHost, TurnContext } from "./types.js";

const WINDOW = 160_000;
const SERVER_PROMPT_TOKENS = 97_384;
const HEADROOM = 2_048;
const MODEL = "qwen3.6-35b-a3b";
/** What the local tokenizer counts for the history; the server counts 97,384 (≈ 20 % more). */
const LOCAL_HISTORY_TOKENS = 80_000;

type Sent = { messages: ProviderMessage[]; max_tokens?: number };

/** Tokenizable report-like text of about `tokens` tokens (the local estimate's own count). */
function textOfTokens(tokens: number): string {
  const rows: string[] = [];
  for (let i = 0, total = 0; total < tokens; i++) {
    const row = `row ${i}: widget-${i} pending weight ${(i * 7) % 101} owner team-${i % 13}`;
    rows.push(row);
    total += countTokens(`${row}\n`);
  }
  return rows.join("\n");
}

function overflowError(promptTokens: number, maxTokens: number): Error {
  const body = JSON.stringify({
    error: {
      code: 400,
      type: "exceed_context_size_error",
      message: `request (${promptTokens} tokens) exceeds the available context size: prompt and max_tokens exceed the context window: ${promptTokens} + ${maxTokens} > ${WINDOW}`
    }
  });
  return Object.assign(new Error(`400 ${body}`), {
    status: 400,
    providerDiagnostics: { status: 400, responseBodyPreview: body }
  });
}

describe("a 400 stating prompt + max_tokens > window", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
    resetLearnedProviderContextLimit();
  });

  it("retries the same history with a smaller max_tokens instead of compacting", async () => {
    const sent: Sent[] = [];
    const gateway = {
      async *streamChatCompletion(request: Sent) {
        sent.push(request);
        if (sent.length === 1) {
          throw overflowError(SERVER_PROMPT_TOKENS, request.max_tokens ?? 0);
        }
        yield contentChunk("done");
        yield finishChunk("stop");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: await makeTempDir("mokun-completion-overflow-"),
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      maxTurns: 4,
      modelForRole: async (role: string) => ({
        role,
        modelId: MODEL,
        source: "default" as const
      }),
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      getServedContextTokens: () => WINDOW,
      getMaxPromptTokens: () => Math.floor(WINDOW * 0.9),
      tools: [
        {
          name: "lookup",
          description: "Look something up.",
          parameters: { type: "object", properties: { q: { type: "string" } } },
          execute: async () => JSON.stringify({ ok: true })
        }
      ]
    } as never);

    await orchestrator.execute(textOfTokens(LOCAL_HISTORY_TOKENS), undefined, "main");

    expect(sent).toHaveLength(2);
    // The failed request really was an overflow: 97,384 + max_tokens > 160,000.
    expect(SERVER_PROMPT_TOKENS + sent[0]!.max_tokens!).toBeGreaterThan(WINDOW);
    // The retry fits against the prompt the server counted — and still asks for
    // as much as fits, not the 1,024 floor.
    expect(sent[1]!.max_tokens!).toBeLessThanOrEqual(WINDOW - SERVER_PROMPT_TOKENS - HEADROOM);
    expect(sent[1]!.max_tokens!).toBeGreaterThan(WINDOW - SERVER_PROMPT_TOKENS - HEADROOM - 2_000);
    // No compaction: the request is the previous one byte for byte (KV prefix intact).
    expect(sent[1]!.messages).toEqual(sent[0]!.messages);
  }, 30_000);
});

function outputCapError(cap: number, requested: number): Error {
  const message = `max_tokens is too large: ${requested}. This model supports at most ${cap} completion tokens, whereas you provided ${requested}.`;
  return Object.assign(new Error(`400 ${message}`), {
    status: 400,
    providerDiagnostics: { status: 400, responseBodyPreview: message }
  });
}

describe("a window overflow that every retry meets again", () => {
  beforeEach(() => {
    resetTokenEstimateCalibration();
    resetLearnedProviderContextLimit();
  });

  it("fails as a window too small once the retry budget is spent", async () => {
    let calls = 0;
    const gateway = {
      async *streamChatCompletion(request: Sent) {
        calls += 1;
        throw overflowError(SERVER_PROMPT_TOKENS, request.max_tokens ?? 0);
        yield contentChunk("unreachable");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: await makeTempDir("mokun-overflow-exhausted-"),
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      maxTurns: 6,
      modelForRole: async (role: string) => ({
        role,
        modelId: MODEL,
        source: "default" as const
      }),
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      getServedContextTokens: () => WINDOW,
      getMaxPromptTokens: () => Math.floor(WINDOW * 0.9),
      tools: []
    } as never);

    await expect(
      orchestrator.execute(textOfTokens(LOCAL_HISTORY_TOKENS), undefined, "main")
    ).rejects.toBeInstanceOf(ContextWindowTooSmallError);

    expect(calls).toBeGreaterThan(1);
  }, 30_000);
});

describe("a 400 stating the model's output cap", () => {
  const CAP = 16_384;

  beforeEach(() => {
    resetTokenEstimateCalibration();
    resetLearnedProviderContextLimit();
    resetLearnedProviderOutputCap();
  });

  it("retries the same history once with max_tokens at the learned cap", async () => {
    const sent: Sent[] = [];
    const gateway = {
      async *streamChatCompletion(request: Sent) {
        sent.push(request);
        if (sent.length === 1) throw outputCapError(CAP, request.max_tokens ?? 0);
        yield contentChunk("done");
        yield finishChunk("stop");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: await makeTempDir("mokun-output-cap-"),
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      maxTurns: 4,
      modelForRole: async (role: string) => ({
        role,
        modelId: MODEL,
        source: "default" as const
      }),
      enable_thinking: false,
      finalQaGateMode: "off" as const,
      getServedContextTokens: () => WINDOW,
      getMaxPromptTokens: () => Math.floor(WINDOW * 0.9),
      tools: [
        {
          name: "lookup",
          description: "Look something up.",
          parameters: { type: "object", properties: { q: { type: "string" } } },
          execute: async () => JSON.stringify({ ok: true })
        }
      ]
    } as never);

    await orchestrator.execute("summarize the open items", undefined, "main");

    expect(sent).toHaveLength(2);
    expect(sent[0]!.max_tokens!).toBeGreaterThan(CAP);
    expect(sent[1]!.max_tokens).toBe(CAP);
    expect(sent[1]!.messages).toEqual(sent[0]!.messages);
    expect(getLearnedProviderOutputCap(MODEL)).toBe(CAP);
    expect(getLearnedProviderContextLimit(MODEL)).toBeUndefined();
  }, 30_000);
});

describe("retryAfterContextPressure", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup(attempts: number) {
    const compact = vi.fn().mockResolvedValue({ compacted: true, summary: "## Goal\n- ship" });
    const afterStructuralCompaction = vi.fn().mockResolvedValue(undefined);
    const host = {
      history: {
        maybeCompactHistory: compact,
        retainRecentMessagesForPayload: vi.fn(),
        shrinkMessagesForProviderPayload: vi.fn(),
        buildRequestMessages: vi.fn().mockResolvedValue([{ role: "user", content: "hi" }])
      },
      systemPrompt: "system",
      recordRecovery: vi.fn((event: object, limit: number) => ({
        ...event,
        attempt: attempts + 1,
        limit,
        allowed: true
      })),
      afterStructuralCompaction,
      transitionTurn: vi.fn(),
      setRunControl: vi.fn(),
      runControlSink: {}
    };
    const output = new RunOutputState();
    for (let turn = 0; turn < 3; turn++) output.beginTurn();
    const tctx = {
      role: "main",
      selectedModel: MODEL,
      modelProfile: { maxContextTokens: 262_144 },
      contextBudget: 144_000,
      requestMessages: [],
      toolSpecs: undefined,
      calibrationEstimatedTokens: 80_000,
      calibrationPromptChars: 300_000,
      providerPayloadRejectionRetries: attempts,
      loopCtx: { output, armRecoveryMode: vi.fn() }
    };
    return { host, tctx, compact, afterStructuralCompaction };
  }

  const run = (ctx: ReturnType<typeof setup>, error: Error): Promise<unknown> =>
    retryAfterContextPressure(
      ctx.host as unknown as OrchestratorHost,
      ctx.tctx as unknown as TurnContext,
      error
    );

  it("compacts when the prompt the server counted leaves no useful room", async () => {
    resetLearnedProviderContextLimit();
    const ctx = setup(0);
    await run(ctx, overflowError(159_500, 65_536)).catch(() => undefined);
    expect(ctx.compact).toHaveBeenCalledTimes(1);
  });

  it("compacts on the second rejection of the same turn even when shrinking looked possible", async () => {
    resetLearnedProviderContextLimit();
    const ctx = setup(1);
    await run(ctx, overflowError(SERVER_PROMPT_TOKENS, 65_536)).catch(() => undefined);
    expect(ctx.compact).toHaveBeenCalledTimes(1);
  });

  it("does not compact on the first rejection when only the completion is too big", async () => {
    resetLearnedProviderContextLimit();
    const ctx = setup(0);
    await run(ctx, overflowError(SERVER_PROMPT_TOKENS, 65_536));
    expect(ctx.host.transitionTurn).toHaveBeenCalledWith(
      "assembling",
      "provider_context_overflow_retry"
    );
    expect(ctx.compact).not.toHaveBeenCalled();
    expect(ctx.afterStructuralCompaction).not.toHaveBeenCalled();
  });

  it("retries an output cap without compacting or learning a window", async () => {
    resetLearnedProviderContextLimit();
    resetLearnedProviderOutputCap();
    const ctx = setup(0);
    (ctx.tctx as { completionMaxTokens?: number }).completionMaxTokens = 65_536;
    await run(ctx, outputCapError(16_384, 65_536));
    expect(ctx.host.transitionTurn).toHaveBeenCalledWith("assembling", "provider_output_cap_retry");
    expect(ctx.compact).not.toHaveBeenCalled();
    expect(ctx.afterStructuralCompaction).not.toHaveBeenCalled();
    expect(ctx.tctx.loopCtx.armRecoveryMode).not.toHaveBeenCalled();
    expect(getLearnedProviderOutputCap(MODEL)).toBe(16_384);
    expect(getLearnedProviderContextLimit(MODEL)).toBeUndefined();
  });

  it("surfaces an output cap the request already respected instead of compacting", async () => {
    resetLearnedProviderOutputCap();
    const ctx = setup(0);
    (ctx.tctx as { completionMaxTokens?: number }).completionMaxTokens = 16_384;
    await expect(run(ctx, outputCapError(16_384, 16_384))).rejects.toThrow();
    expect(ctx.compact).not.toHaveBeenCalled();
  });
});
