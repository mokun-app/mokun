import { describe, expect, it, beforeEach } from "vitest";

import {
  applyLearnedContextLimitToBudget,
  resolvePreflightPressureTokens,
  getLearnedProviderContextLimit,
  isRecoverableContentInspectionRejection,
  isRecoverableContextOverflowRejection,
  isRecoverableProviderContextPressure,
  looksLikeContentInspectionNotice,
  noteSuccessfulPromptTokens,
  parseProviderContextBreakdown,
  parseProviderContextLimitTokens,
  recordProviderContextLimit,
  resetLearnedProviderContextLimit,
  looksLikeContextOverflowNotice,
  resolveCompactionKeepRecentTurns,
  resolveCompactionPressureTokens,
  resolvePostCompactionGrowthThreshold,
  resolvePostCompactionKeepTokenBudget,
  shrinkKeepRecentTurnsForTokenBudget,
  resolvePressureBridgeKeep,
  shouldAllowMidEpochStructuralCompaction,
  resolveContextBridgePolishMode,
  resolveDefaultCompactionThreshold,
  DEFAULT_COMPACTION_KEEP_RECENT_TURNS,
  MIN_COMPACTION_KEEP_RECENT_TURNS,
  MIN_POST_COMPACTION_GROWTH_TOKENS,
  POST_COMPACTION_KEEP_TOKEN_RATIO,
  POST_COMPACTION_KEEP_MIN_RATIO,
  POST_COMPACTION_KEEP_MAX_RATIO,
  COMPACTION_KEEP_TOOL_SLIM
} from "./prompt-compaction-policy.js";
import {
  getLearnedProviderOutputCap,
  isProviderOutputCapRejection,
  parseProviderOutputCapTokens,
  recordProviderOutputCap,
  resetLearnedProviderOutputCap
} from "../provider-limits/provider-output-cap.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "../../../models/context-window-discovery.js";
import { anthropicHttpError } from "../../../provider/anthropic-transport.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { slimTailToolResults } from "../tool-call/tool-result-slim.js";

function providerError(
  message: string,
  diagnostics: {
    status?: number;
    responseBodyPreview?: string;
    payloadBytes?: number;
    messages?: number;
  } = {}
): Error {
  const error = new Error(message) as Error & {
    status?: number;
    providerDiagnostics?: typeof diagnostics;
  };
  if (diagnostics.status !== undefined) error.status = diagnostics.status;
  error.providerDiagnostics = diagnostics;
  return error;
}

describe("resolveCompactionKeepRecentTurns", () => {
  it("preserves the default keep window without token pressure", () => {
    expect(
      resolveCompactionKeepRecentTurns({
        semanticTurnCount: 40,
        tokenPressure: false
      })
    ).toEqual({
      keepRecentTurns: DEFAULT_COMPACTION_KEEP_RECENT_TURNS,
      canBridge: true
    });
  });

  it("vetoes bridging when there are too few turns and no pressure", () => {
    expect(
      resolveCompactionKeepRecentTurns({
        semanticTurnCount: 20,
        tokenPressure: false
      }).canBridge
    ).toBe(false);
  });

  it("shrinks keep-recent under token pressure so short threads can still bridge", () => {
    // The user scenario: ~10 semantic turns, default keep=24 used to veto.
    const resolved = resolveCompactionKeepRecentTurns({
      semanticTurnCount: 10,
      tokenPressure: true
    });
    expect(resolved.canBridge).toBe(true);
    expect(resolved.keepRecentTurns).toBe(7);
    expect(resolved.keepRecentTurns).toBeGreaterThanOrEqual(MIN_COMPACTION_KEEP_RECENT_TURNS);
  });

  it("refuses bridging when even the minimum keep window has nothing to compact", () => {
    expect(
      resolveCompactionKeepRecentTurns({
        semanticTurnCount: 6,
        tokenPressure: true
      })
    ).toEqual({
      keepRecentTurns: DEFAULT_COMPACTION_KEEP_RECENT_TURNS,
      canBridge: false
    });
  });
});

describe("post-compaction keep token budget", () => {
  it("scales with the live prompt budget (local and large remote windows)", () => {
    expect(resolvePostCompactionKeepTokenBudget(93_772)).toBe(
      Math.floor(93_772 * POST_COMPACTION_KEEP_TOKEN_RATIO)
    );
    // Claude-class 200k: must NOT be capped at a soak-local absolute (was 40k).
    expect(resolvePostCompactionKeepTokenBudget(200_000)).toBe(
      Math.floor(200_000 * POST_COMPACTION_KEEP_TOKEN_RATIO)
    );
    expect(resolvePostCompactionKeepTokenBudget(200_000)).toBeGreaterThan(40_000);
    // Tiny window: floor/ceiling stay fractional — never force 12k into an 8k budget.
    const small = resolvePostCompactionKeepTokenBudget(8_000);
    expect(small).toBe(Math.floor(8_000 * POST_COMPACTION_KEEP_TOKEN_RATIO));
    expect(small).toBeLessThanOrEqual(Math.floor(8_000 * POST_COMPACTION_KEEP_MAX_RATIO));
    expect(small).toBeGreaterThanOrEqual(Math.floor(8_000 * POST_COMPACTION_KEEP_MIN_RATIO));
  });

  it("shrinks keep turns when the recent slice is dominated by fat tool dumps", () => {
    const fat = "x".repeat(40_000);
    const messages: ProviderMessage[] = [];
    for (let i = 0; i < 12; i++) {
      messages.push({ role: "user", content: `checkpoint ${i}` });
      messages.push({ role: "assistant", content: "", tool_calls: [] });
      messages.push({
        role: "tool",
        tool_call_id: `c${i}`,
        content: fat
      });
    }
    // Char/4 stand-in — same order of magnitude as soak fixture reads.
    const estimate = (m: ProviderMessage) =>
      Math.ceil(((typeof m.content === "string" ? m.content.length : 0) + 8) / 4);

    const before = shrinkKeepRecentTurnsForTokenBudget({
      messages,
      keepRecentTurns: 24,
      maxRecentTokens: resolvePostCompactionKeepTokenBudget(93_772),
      estimateTokens: estimate
    });
    expect(before.keepRecentTurns).toBeLessThan(24);
    expect(before.keepRecentTurns).toBeGreaterThanOrEqual(MIN_COMPACTION_KEEP_RECENT_TURNS);
    // Either under budget, or already at the minimum keep floor.
    if (before.keepRecentTurns > MIN_COMPACTION_KEEP_RECENT_TURNS) {
      expect(before.recentTokens).toBeLessThanOrEqual(resolvePostCompactionKeepTokenBudget(93_772));
    }
  });

  it("slims older keep-window tool bodies while preserving the newest results", () => {
    const fat = "path/fixtures/record.md\n" + "y".repeat(20_000);
    const recent: ProviderMessage[] = [
      { role: "tool", tool_call_id: "old1", content: fat },
      { role: "tool", tool_call_id: "old2", content: fat },
      { role: "tool", tool_call_id: "new1", content: fat },
      { role: "tool", tool_call_id: "new2", content: fat },
      { role: "tool", tool_call_id: "new3", content: fat }
    ];
    const slimmed = slimTailToolResults(recent, COMPACTION_KEEP_TOOL_SLIM);
    expect(slimmed[0]?.content).toContain("MOKUN TOOL RESULT FOLD");
    expect(slimmed[1]?.content).toContain("MOKUN TOOL RESULT FOLD");
    expect(slimmed[2]?.content).toBe(fat);
    expect(slimmed[3]?.content).toBe(fat);
    expect(slimmed[4]?.content).toBe(fat);
  });
});

describe("context overflow recovery", () => {
  beforeEach(() => {
    resetLearnedProviderContextLimit();
  });

  it("detects llama.cpp available-context-size rejections", () => {
    const error = providerError("request failed", {
      status: 400,
      responseBodyPreview:
        "request (72647 tokens) exceeds the available context size (72192 tokens), try increasing it"
    });
    expect(isRecoverableContextOverflowRejection(error)).toBe(true);
    expect(isRecoverableProviderContextPressure(error, 64_800)).toBe(true);
    expect(parseProviderContextLimitTokens(error)).toBe(72_192);
  });

  it("learns the window from prompt+max_tokens sum rejections", () => {
    const llamaSum = providerError("Provider request failed with 400", {
      status: 400,
      responseBodyPreview: "prompt and max_tokens exceed the context window: 95108 + 65536 > 160000"
    });
    expect(isRecoverableContextOverflowRejection(llamaSum)).toBe(true);
    expect(parseProviderContextLimitTokens(llamaSum)).toBe(160_000);

    const anthropicSum = providerError("bad request", {
      status: 400,
      responseBodyPreview:
        "input length and max_tokens exceed context limit: 188240 + 21333 > 200000"
    });
    expect(isRecoverableContextOverflowRejection(anthropicSum)).toBe(true);
    expect(parseProviderContextLimitTokens(anthropicSum)).toBe(200_000);
  });

  it("learns the window, not the prompt size, from Anthropic prompt-too-long", () => {
    const body = JSON.stringify({
      type: "error",
      error: {
        type: "invalid_request_error",
        message: "prompt is too long: 1000123 tokens > 1000000 maximum"
      }
    });
    const error = anthropicHttpError("Anthropic request", 400, body, undefined);
    expect(isRecoverableContextOverflowRejection(error)).toBe(true);
    expect(parseProviderContextLimitTokens(error)).toBe(1_000_000);
    expect(parseProviderContextBreakdown(error)).toEqual({
      promptTokens: 1_000_123,
      maxTokens: 0,
      windowTokens: 1_000_000
    });
    recordProviderContextLimit(parseProviderContextLimitTokens(error)!, "claude-test");
    expect(getLearnedProviderContextLimit("claude-test")).toBe(1_000_000);
  });

  it("learns the window from the Gemini input-token-count rejection", () => {
    const gemini = providerError("Provider request failed with 400", {
      status: 400,
      responseBodyPreview:
        "The input token count (1050000) exceeds the maximum number of tokens allowed (1048576)."
    });
    expect(parseProviderContextLimitTokens(gemini)).toBe(1_048_576);
    expect(parseProviderContextBreakdown(gemini)?.promptTokens).toBe(1_050_000);
  });

  it("rejects a prompt-over-window pair that is not over the window", () => {
    const swapped = providerError("bad request", {
      status: 400,
      responseBodyPreview: "prompt is too long: 900000 tokens > 1000000 maximum"
    });
    expect(parseProviderContextBreakdown(swapped)).toBeUndefined();
    expect(parseProviderContextLimitTokens(swapped)).toBeUndefined();
  });

  it("detects hosted history-truncation and message-count refusals", () => {
    const truncated = providerError("Provider request failed with 400", {
      status: 400,
      responseBodyPreview:
        "Message total contains 204 messages. [ERROR]: History was truncated/replaced — send a shorter prompt",
      messages: 204
    });
    expect(isRecoverableContextOverflowRejection(truncated)).toBe(true);
    expect(isRecoverableProviderContextPressure(truncated, 64_800)).toBe(true);

    const openAi = providerError("bad request", {
      status: 400,
      responseBodyPreview:
        "This model's maximum context length is 8192 tokens. However, you requested 9200 tokens in the messages. Please reduce the length of the messages or completion."
    });
    expect(isRecoverableContextOverflowRejection(openAi)).toBe(true);

    const openRouter = providerError("bad request", {
      status: 400,
      responseBodyPreview:
        'Please reduce the length of either one, or use the "middle-out" transform to compress your prompt automatically.'
    });
    expect(isRecoverableContextOverflowRejection(openRouter)).toBe(true);

    const anthropic = providerError("bad request", {
      status: 400,
      responseBodyPreview:
        "input length and max_tokens exceed context limit: 188240 + 21333 > 200000"
    });
    expect(isRecoverableContextOverflowRejection(anthropic)).toBe(true);

    const gemini = providerError("Provider request failed with 500", {
      status: 500,
      responseBodyPreview:
        "The input token count (1050000) exceeds the maximum number of tokens allowed (1048576)."
    });
    expect(isRecoverableContextOverflowRejection(gemini)).toBe(true);
  });

  it("leaves bare timeouts to the transport retry path", () => {
    const timeout = providerError(
      "Provider request timed out after 120000ms — the connection was dropped"
    );
    // Bare timeout with a small request must not steal the transport-retry path.
    expect(isRecoverableProviderContextPressure(timeout, 64_800)).toBe(false);
    expect(isRecoverableProviderContextPressure(timeout, 64_800)).toBe(false);

    // Timeout envelope that already carries the upstream truncate reason.
    const wrapped = providerError(
      "Provider request timed out. Message total contains 204 messages. History was truncated/replaced"
    );
    expect(isRecoverableProviderContextPressure(wrapped, 64_800)).toBe(true);
  });

  it("does not treat rate limits or schema 400s as context overflow", () => {
    const rateLimited = providerError("Provider request failed with 429", {
      status: 429,
      responseBodyPreview: "Rate limit exceeded: too many requests"
    });
    expect(isRecoverableContextOverflowRejection(rateLimited)).toBe(false);
    expect(isRecoverableProviderContextPressure(rateLimited, 64_800)).toBe(false);

    const schema = providerError("bad request", {
      status: 400,
      responseBodyPreview: "invalid tool schema"
    });
    expect(isRecoverableContextOverflowRejection(schema)).toBe(false);
  });

  it("does not treat unrelated 400 bodies as context overflow", () => {
    const error = providerError("bad request", {
      status: 400,
      responseBodyPreview: "invalid tool schema"
    });
    expect(isRecoverableContextOverflowRejection(error)).toBe(false);
  });

  it("classifies content-inspection 400s separately from overflow/payload", () => {
    const body =
      '{"error":{"message":"DashscopeException - <400> InternalError.Algo.DataInspectionFailed: Input text data may contain inappropriate content.","type":"invalid_request_error","code":"invalid_parameter"}}';
    const error = providerError("Provider rejected the request with HTTP 400", {
      status: 400,
      responseBodyPreview: body
    });
    expect(isRecoverableContentInspectionRejection(error)).toBe(true);
    expect(isRecoverableContextOverflowRejection(error)).toBe(false);
    expect(looksLikeContentInspectionNotice(`${error.message}\n${body}`)).toBe(true);
  });

  it("does not treat schema 400s as content inspection", () => {
    const error = providerError("bad request", {
      status: 400,
      responseBodyPreview: "invalid tool schema"
    });
    expect(isRecoverableContentInspectionRejection(error)).toBe(false);
  });

  it("learns n_ctx and caps the effective prompt budget", () => {
    recordProviderContextLimit(72_192);
    expect(getLearnedProviderContextLimit()).toBe(72_192);
    // 90% of 72192 = 64972; min with a larger settings budget.
    expect(applyLearnedContextLimitToBudget(110_592)).toBe(64_972);
    // Smaller settings budget still wins.
    expect(applyLearnedContextLimitToBudget(50_000)).toBe(50_000);
  });

  it("keeps the sticky-min learned limit across observations", () => {
    recordProviderContextLimit(80_000);
    recordProviderContextLimit(72_192);
    recordProviderContextLimit(90_000);
    expect(getLearnedProviderContextLimit()).toBe(72_192);
  });

  it("never lets one model's overflow cap another model", () => {
    // The regression: a single process-wide number meant one overflow against a
    // small-n_ctx server capped every later model for the life of the runtime
    // process — which for the GUI daemon is days.
    recordProviderContextLimit(32_768, "small-ctx-model");
    expect(getLearnedProviderContextLimit("small-ctx-model")).toBe(32_768);
    expect(getLearnedProviderContextLimit("big-ctx-model")).toBeUndefined();
    expect(applyLearnedContextLimitToBudget(131_072, "big-ctx-model")).toBe(131_072);
    expect(applyLearnedContextLimitToBudget(131_072, "small-ctx-model")).toBe(29_491);
  });

  it("keeps sticky-min per model rather than across models", () => {
    recordProviderContextLimit(80_000, "model-a");
    recordProviderContextLimit(40_000, "model-b");
    recordProviderContextLimit(90_000, "model-a");
    expect(getLearnedProviderContextLimit("model-a")).toBe(80_000);
    expect(getLearnedProviderContextLimit("model-b")).toBe(40_000);
  });

  it("expires a learned limit so a restarted server is not capped forever", () => {
    // The direct counter-proof ("a bigger prompt went through") is correct but
    // nearly unreachable: the budget is capped at 0.9 × learned, so the prompt
    // only EXCEEDS the limit when the local estimate undercounts by >11 % — and
    // token calibration keeps shrinking that error. The better the harness got,
    // the more permanently a wrong n_ctx stuck (audit H4).
    const t0 = 1_000_000;
    recordProviderContextLimit(8_192, "restarted-model", t0);

    // Prompts inside the limit neither disprove nor expire it on their own.
    for (let i = 0; i < 19; i++) {
      noteSuccessfulPromptTokens(7_000, "restarted-model", t0 + 60_000);
    }
    expect(getLearnedProviderContextLimit("restarted-model")).toBe(8_192);

    // Enough successes but not enough time: still capped.
    noteSuccessfulPromptTokens(7_000, "restarted-model", t0 + 60_000);
    expect(getLearnedProviderContextLimit("restarted-model")).toBe(8_192);

    // Both conditions met — drop it and let the next request measure the window.
    noteSuccessfulPromptTokens(7_000, "restarted-model", t0 + 16 * 60_000);
    expect(getLearnedProviderContextLimit("restarted-model")).toBeUndefined();
  });

  it("still drops the limit immediately when a bigger prompt succeeds", () => {
    recordProviderContextLimit(8_192, "undercounted-model", 5_000);
    noteSuccessfulPromptTokens(9_000, "undercounted-model", 5_001);
    expect(getLearnedProviderContextLimit("undercounted-model")).toBeUndefined();
  });

  it("restarts the expiry window when a fresh overflow re-confirms the limit", () => {
    const t0 = 2_000_000;
    recordProviderContextLimit(8_192, "confirmed-model", t0);
    for (let i = 0; i < 20; i++) {
      noteSuccessfulPromptTokens(7_000, "confirmed-model", t0 + 1_000);
    }
    // A real overflow at t0+14min: the value is proven again, so the clock and
    // the success count both reset and the probe must not fire at t0+16min.
    recordProviderContextLimit(8_192, "confirmed-model", t0 + 14 * 60_000);
    noteSuccessfulPromptTokens(7_000, "confirmed-model", t0 + 16 * 60_000);
    expect(getLearnedProviderContextLimit("confirmed-model")).toBe(8_192);
  });
});

describe("resolveCompactionPressureTokens", () => {
  it("floors the local estimate with the last provider-reported prompt size", () => {
    // Safety Buffer case: estimate under-counts, llama already ate the headroom.
    expect(resolveCompactionPressureTokens(60_000, 67_247)).toBe(67_247);
    expect(resolveCompactionPressureTokens(70_000, 67_247)).toBe(70_000);
    expect(resolveCompactionPressureTokens(60_000, undefined)).toBe(60_000);
  });
});

describe("resolvePressureBridgeKeep", () => {
  const roles = (spec: string): string[] =>
    spec.split("").map((c) => ({ u: "user", a: "assistant", t: "tool", s: "system" })[c]!);

  it("rescues the bridge from the window retention would have kept", () => {
    // The measured trap: 12 raw messages that are mostly harness notices and
    // tool results hold only a few semantic turns, so the bridge's turn-count
    // gate never passes again once retention has run.
    const keep = resolvePressureBridgeKeep({
      roles: roles("uauatstsstuatt"),
      retentionWindowMessages: 8
    });
    expect(keep).not.toBeNull();
    expect(keep).toBeGreaterThanOrEqual(1);
  });

  it("keeps no more turns than the retention window actually contains", () => {
    // Window = last 4 messages = t,t,u,a → 2 semantic turns available.
    expect(
      resolvePressureBridgeKeep({ roles: roles("uauauattua"), retentionWindowMessages: 4 })
    ).toBe(2);
  });

  it("returns null when there is nothing left to summarize", () => {
    // All tool output: no turn to keep and no turn to compact.
    expect(
      resolvePressureBridgeKeep({ roles: roles("tttttttt"), retentionWindowMessages: 4 })
    ).toBeNull();
    // A single semantic turn cannot be both kept and summarized.
    expect(
      resolvePressureBridgeKeep({ roles: roles("uttttttt"), retentionWindowMessages: 8 })
    ).toBeNull();
  });
});

describe("shouldAllowMidEpochStructuralCompaction", () => {
  it("always allows user bypass and elapsed model-bridge epochs", () => {
    expect(
      shouldAllowMidEpochStructuralCompaction({
        bypassEpochGate: true,
        modelBridgeAllowed: false,
        tokenPressure: false,
        historyTokens: 1_000,
        tokensAtLastStructuralCompaction: 1_000,
        budgetTokens: 100_000
      })
    ).toBe(true);
    expect(
      shouldAllowMidEpochStructuralCompaction({
        modelBridgeAllowed: true,
        tokenPressure: false,
        historyTokens: 1_000,
        tokensAtLastStructuralCompaction: 1_000,
        budgetTokens: 100_000
      })
    ).toBe(true);
  });

  it("blocks mid-epoch rewrites without enough post-compaction growth", () => {
    expect(
      shouldAllowMidEpochStructuralCompaction({
        modelBridgeAllowed: false,
        tokenPressure: true,
        historyTokens: 10_000,
        tokensAtLastStructuralCompaction: 9_500,
        budgetTokens: 100_000
      })
    ).toBe(false);
  });

  it("re-opens mid-epoch splicing once history has grown past the threshold", () => {
    const budget = 100_000;
    const last = 40_000;
    const needed = resolvePostCompactionGrowthThreshold(budget);
    expect(needed).toBeGreaterThanOrEqual(MIN_POST_COMPACTION_GROWTH_TOKENS);
    expect(needed).toBeLessThanOrEqual(Math.floor(budget * 0.2));
    expect(
      shouldAllowMidEpochStructuralCompaction({
        modelBridgeAllowed: false,
        tokenPressure: true,
        historyTokens: last + needed,
        tokensAtLastStructuralCompaction: last,
        budgetTokens: budget
      })
    ).toBe(true);
  });

  it("allows the first structural pass when no baseline exists yet", () => {
    expect(
      shouldAllowMidEpochStructuralCompaction({
        modelBridgeAllowed: false,
        tokenPressure: true,
        historyTokens: 50_000,
        tokensAtLastStructuralCompaction: undefined,
        budgetTokens: 100_000
      })
    ).toBe(true);
  });
});

describe("resolveContextBridgePolishMode", () => {
  it("uses append-turn when a live surface fits under the served window", () => {
    expect(
      resolveContextBridgePolishMode({
        hasLiveSurface: true,
        estimatedTokens: 70_000,
        contextCeilingTokens: 104_192
      })
    ).toBe("append-turn");
  });

  it("uses the deterministic seed when there is no live surface", () => {
    expect(
      resolveContextBridgePolishMode({
        hasLiveSurface: false,
        estimatedTokens: 70_000,
        contextCeilingTokens: 104_192
      })
    ).toBe("deterministic");
  });

  it("uses the deterministic seed when the live prompt is already near the window", () => {
    expect(
      resolveContextBridgePolishMode({
        hasLiveSurface: true,
        estimatedTokens: 102_000,
        contextCeilingTokens: 104_192
      })
    ).toBe("deterministic");
  });
});

describe("resolvePreflightPressureTokens", () => {
  it("ignores the pre-compaction provider floor after a compaction in the same assemble", () => {
    const withProviderFloor = (estimate: number) => Math.max(estimate, 145_011);
    expect(
      resolvePreflightPressureTokens({
        estimatedPromptTokens: 41_950,
        compactedThisAssemble: true,
        withProviderFloor
      })
    ).toBe(41_950);
    expect(
      resolvePreflightPressureTokens({
        estimatedPromptTokens: 41_950,
        compactedThisAssemble: false,
        withProviderFloor
      })
    ).toBe(145_011);
  });
});

describe("resolveDefaultCompactionThreshold", () => {
  it("compacts at the default window share while the live window is unknown", () => {
    const expected = Math.floor(DEFAULT_MAX_CONTEXT_TOKENS * 0.9);
    expect(resolveDefaultCompactionThreshold(undefined)).toBe(expected);
    expect(resolveDefaultCompactionThreshold(0)).toBe(expected);
    expect(resolveDefaultCompactionThreshold(Number.NaN)).toBe(expected);
  });

  it("scales with a known prompt budget and keeps the floor for tiny budgets", () => {
    expect(resolveDefaultCompactionThreshold(160_000)).toBe(144_000);
    expect(resolveDefaultCompactionThreshold(4_096)).toBe(8_192);
  });
});

describe("output cap rejections", () => {
  beforeEach(() => {
    resetLearnedProviderContextLimit();
    resetLearnedProviderOutputCap();
  });

  const reject = (message: string) =>
    providerError("Provider request failed with 400", {
      status: 400,
      responseBodyPreview: message
    });

  it("reads the cap from the Anthropic, OpenAI and Azure wire texts", () => {
    const anthropicBody = JSON.stringify({
      type: "error",
      error: {
        type: "invalid_request_error",
        message:
          "max_tokens: 65536 > 64000, which is the maximum allowed number of output tokens for claude-sample-model"
      }
    });
    expect(
      parseProviderOutputCapTokens(
        anthropicHttpError("Anthropic request", 400, anthropicBody, undefined)
      )
    ).toBe(64_000);
    expect(
      parseProviderOutputCapTokens(
        reject(
          "max_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536."
        )
      )
    ).toBe(16_384);
    expect(
      parseProviderOutputCapTokens(
        reject(
          "max_completion_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536."
        )
      )
    ).toBe(16_384);
    expect(
      parseProviderOutputCapTokens(
        reject(
          "Invalid value for 'max_tokens': integer above maximum value. Expected a value <= 8192, but got 65536 instead."
        )
      )
    ).toBe(8_192);
    expect(
      parseProviderOutputCapTokens(
        reject("max_tokens must be less than or equal to 8192, but got 65536")
      )
    ).toBe(8_192);
    expect(
      parseProviderOutputCapTokens(
        reject("Invalid max_tokens, the valid range of max_tokens is [1, 8192]")
      )
    ).toBe(8_192);
  });

  it("is not a context overflow: no window is learned and nothing is compacted", () => {
    const error = reject(
      "max_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536."
    );
    expect(isProviderOutputCapRejection(error)).toBe(true);
    expect(isRecoverableProviderContextPressure(error, 64_800)).toBe(true);
    expect(isRecoverableContextOverflowRejection(error)).toBe(false);
    expect(
      looksLikeContextOverflowNotice(
        "max_tokens is too large: 65536. This model supports at most 16384 completion tokens (too many tokens)"
      )
    ).toBe(false);
    expect(parseProviderContextLimitTokens(error)).toBeUndefined();
    expect(parseProviderContextBreakdown(error)).toBeUndefined();
    expect(getLearnedProviderContextLimit("m")).toBeUndefined();
  });

  it("leaves a vLLM window message to the context parser", () => {
    const error = reject(
      "'max_tokens' or 'max_completion_tokens' is too large: 65536. This model's maximum context length is 32768 tokens and your request has 1200 input tokens (65536 > 32768 - 1200)."
    );
    expect(parseProviderOutputCapTokens(error)).toBeUndefined();
    expect(isProviderOutputCapRejection(error)).toBe(false);
    expect(isRecoverableContextOverflowRejection(error)).toBe(true);
    expect(parseProviderContextLimitTokens(error)).toBe(32_768);
  });

  it("ignores a window sum, a non-400 and a cap below the noise floor", () => {
    expect(
      parseProviderOutputCapTokens(
        reject("prompt and max_tokens exceed the context window: 95108 + 65536 > 160000")
      )
    ).toBeUndefined();
    expect(
      isProviderOutputCapRejection(
        providerError("x", {
          status: 429,
          responseBodyPreview: "supports at most 16384 completion tokens"
        })
      )
    ).toBe(false);
    expect(
      parseProviderOutputCapTokens(reject("supports at most 12 completion tokens"))
    ).toBeUndefined();
  });

  it("keeps the smallest cap per model and never touches the context limit", () => {
    recordProviderOutputCap(16_384, "azure-alias");
    recordProviderOutputCap(32_768, "azure-alias");
    recordProviderOutputCap(8_192, "azure-alias");
    recordProviderOutputCap(100, "azure-alias");
    expect(getLearnedProviderOutputCap("azure-alias")).toBe(8_192);
    expect(getLearnedProviderOutputCap("other")).toBeUndefined();
    expect(getLearnedProviderContextLimit("azure-alias")).toBeUndefined();
  });
});
