import { describe, expect, it, beforeEach } from "vitest";

import {
  estimateMessageTokens,
  estimatePromptChars,
  estimatePromptTokens,
  hasUsefulCompletionRoom,
  planCompletionShrinkRetry,
  planOutputCapRetry,
  resolveCompletionBudget,
  resolveDesiredTurnMaxTokens,
  resolveEffectivePromptBudget,
  resolvePreDiscoveryContextTokens,
  THINKING_TURN_MIN_COMPLETION_TOKENS,
  toolResultRoomTokens
} from "./provider-payload-policy.js";
import {
  parseProviderContextBreakdown,
  getLearnedProviderContextLimit,
  recordProviderContextLimit,
  resetLearnedProviderContextLimit
} from "../history/prompt-compaction-policy.js";
import { recordProviderOutputCap, resetLearnedProviderOutputCap } from "./provider-output-cap.js";
import {
  recordTokenEstimateObservation,
  resetTokenEstimateCalibration
} from "../../../models/token-calibration.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { countTokens, tokenMemoStats } from "../../../utils/tokenizer.js";

// Regression: a 1.28MB photo (~1.7MB base64) must not be counted as text.
// Counting it force-compacted the whole history and then aborted the request
// with "payload still too large after compaction" before the provider call.
describe("image attachments in payload estimation", () => {
  const fakeBase64 = "A".repeat(1_700_000);
  const messagesWithImage: ProviderMessage[] = [
    { role: "system", content: "You are a helpful assistant." },
    {
      role: "user",
      content: [
        { type: "text", text: "Analysiere bitte dieses Bild" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${fakeBase64}` } }
      ]
    }
  ];

  it("estimatePromptTokens charges images a flat cost, not base64 length", () => {
    const tokens = estimatePromptTokens(messagesWithImage, undefined);
    // Text is tiny; the image must land near the flat per-image estimate
    // instead of the ~400k tokens the base64 string would tokenize to.
    expect(tokens).toBeGreaterThan(1_000);
    expect(tokens).toBeLessThan(3_000);
  });

  it("estimatePromptChars charges a flat image stand-in so calibration stays paired (L12)", () => {
    const textOnly = estimatePromptChars(
      [{ role: "user", content: "Analysiere bitte dieses Bild" }],
      undefined
    );
    const withImage = estimatePromptChars(messagesWithImage, undefined);
    // Must grow by the flat stand-in, not by millions of base64 chars.
    expect(withImage - textOnly).toBeGreaterThan(4_000);
    expect(withImage - textOnly).toBeLessThan(20_000);
  });

  it("estimatePromptTokens includes reasoning_content for the compaction gate (L2)", () => {
    const reasoning = "thinking step by step about the next edit ".repeat(2_000);
    const without = estimatePromptTokens([{ role: "assistant", content: "done" }], undefined);
    const withReasoning = estimatePromptTokens(
      [{ role: "assistant", content: "done", reasoning_content: reasoning }],
      undefined
    );
    // Must grow by the reasoning mass — not stay flat while aging policy
    // already counted it.
    expect(withReasoning).toBeGreaterThan(without + 5_000);
  });
});

describe("resolveCompletionBudget", () => {
  // The measured 2026-07-25 configuration.
  const profile = { maxContextTokens: 262_144 } as any;

  it("fits the completion into what the server actually loaded", () => {
    const budget = resolveCompletionBudget({
      desiredMaxTokens: 65_536,
      modelProfile: profile,
      promptTokens: 100_000,
      servedContextTokens: 122_880
    });
    expect(budget).toBe(122_880 - 100_000 - 2_048);
    expect(100_000 + budget).toBeLessThanOrEqual(122_880);
  });

  it("leaves a small request untouched", () => {
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: 8_192,
        modelProfile: profile,
        promptTokens: 10_000,
        servedContextTokens: 122_880
      })
    ).toBe(8_192);
  });

  it("falls back to the pre-discovery default window (not the 262k architecture) when unknown", () => {
    // Half of DEFAULT_MAX_CONTEXT_TOKENS (65_536), never half the catalog 262k.
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 100_000,
        servedContextTokens: undefined
      })
    ).toBe(32_768);
    expect(resolvePreDiscoveryContextTokens(profile)).toBe(65_536);
  });

  it("sizes the prompt budget from the pre-discovery window until the live window is known", () => {
    const qwen = { maxContextTokens: 262_144, recommendedMaxPromptTokens: 131_072 } as any;
    // Profile ratio (131_072 / 262_144) applied to the 65_536 default window.
    expect(resolveEffectivePromptBudget(qwen, undefined)).toBe(Math.floor(32_768 * 0.95));
    // A configured / live window stays authoritative.
    expect(resolveEffectivePromptBudget(qwen, 100_000)).toBe(100_000);
    const small = { maxContextTokens: 32_768, recommendedMaxPromptTokens: 24_000 } as any;
    expect(resolvePreDiscoveryContextTokens(small)).toBe(32_768);
    expect(resolveEffectivePromptBudget(small, undefined)).toBe(Math.floor(24_000 * 0.95));
  });

  it("asks for one token, never zero, when the prompt already fills the window", () => {
    // `max_tokens: 0` is rejected by OpenAI/Anthropic as an invalid argument, which
    // hides the real context overflow the reactive compaction path keys on.
    for (const promptTokens of [122_000, 122_880, 130_000]) {
      expect(
        resolveCompletionBudget({
          desiredMaxTokens: 65_536,
          modelProfile: profile,
          promptTokens,
          servedContextTokens: 122_880
        })
      ).toBe(1);
    }
  });

  it("returns leftover room when below the useful-reply floor instead of inventing tokens", () => {
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 120_000,
        servedContextTokens: 122_880
      })
    ).toBe(122_880 - 120_000 - 2_048);
  });

  it("names a budget without room for a useful reply, in the headroom band and past the window", () => {
    const budgetAt = (promptTokens: number) =>
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens,
        servedContextTokens: 122_880
      });
    // Fits the window yet leaves under the floor: still a request a server would answer.
    expect(hasUsefulCompletionRoom(budgetAt(120_000))).toBe(false);
    expect(hasUsefulCompletionRoom(budgetAt(122_879))).toBe(false);
    expect(hasUsefulCompletionRoom(budgetAt(130_000))).toBe(false);
    expect(hasUsefulCompletionRoom(budgetAt(10_000))).toBe(true);
    // Exactly the floor of leftover room is still a useful reply.
    expect(hasUsefulCompletionRoom(budgetAt(122_880 - 2_048 - 1_024))).toBe(true);
  });

  it("uses the served window as authoritative when it exceeds the static profile", () => {
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: 400_000,
        modelProfile: profile,
        promptTokens: 1_000,
        servedContextTokens: 1_000_000
      })
    ).toBe(400_000);
  });

  describe("learned live window clamp", () => {
    beforeEach(() => {
      resetLearnedProviderContextLimit();
    });

    it("caps a discovery-reported window at the learned live n_ctx", () => {
      recordProviderContextLimit(160_000, "qwen3.6-35b-a3b");
      const budget = resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 95_108,
        servedContextTokens: 262_144,
        modelId: "qwen3.6-35b-a3b"
      });
      expect(budget).toBe(160_000 - 95_108 - 2_048);
      expect(95_108 + budget).toBeLessThanOrEqual(160_000);
    });

    it("uses the learned live n_ctx as the window when discovery never answered", () => {
      recordProviderContextLimit(160_000, "qwen3.6-35b-a3b");
      const budget = resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 95_108,
        modelId: "qwen3.6-35b-a3b"
      });
      expect(budget).toBe(160_000 - 95_108 - 2_048);
    });

    it("does not let one model's learned window cap another model", () => {
      recordProviderContextLimit(160_000, "small-ctx-model");
      expect(
        resolveCompletionBudget({
          desiredMaxTokens: 65_536,
          modelProfile: profile,
          promptTokens: 10_000,
          servedContextTokens: 262_144,
          modelId: "big-ctx-model"
        })
      ).toBe(65_536);
    });

    it("asks for one token when the prompt alone fills the learned window", () => {
      recordProviderContextLimit(160_000, "qwen3.6-35b-a3b");
      expect(
        resolveCompletionBudget({
          desiredMaxTokens: 65_536,
          modelProfile: profile,
          promptTokens: 159_500,
          modelId: "qwen3.6-35b-a3b"
        })
      ).toBe(1);
    });
  });
});

describe("completion headroom from the measured estimate error", () => {
  const profile = { maxContextTokens: 262_144 } as any;
  beforeEach(() => {
    resetTokenEstimateCalibration();
    resetLearnedProviderContextLimit();
  });

  it("grows with the prompt once the estimate has been seen to undercount", () => {
    recordTokenEstimateObservation("m", 50_000, 50_000);
    recordTokenEstimateObservation("m", 50_000, 60_000); // 60k real vs 53k calibrated
    const budget = (promptTokens: number) =>
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens,
        servedContextTokens: 160_000,
        modelId: "m"
      });
    const flat = 160_000 - 90_000 - 2_048;
    expect(budget(90_000)).toBeLessThan(flat - 5_000);
    // A small prompt barely moves: the error is a fraction of the prompt.
    expect(budget(10_000)).toBe(65_536);
  });

  it("parses what a prompt + max_tokens rejection counted", () => {
    const error = new Error(
      "400 prompt and max_tokens exceed the context window: 97384 + 65536 > 160000"
    );
    expect(parseProviderContextBreakdown(error)).toEqual({
      promptTokens: 97_384,
      maxTokens: 65_536,
      windowTokens: 160_000
    });
    expect(parseProviderContextBreakdown(new Error("n_ctx=160000"))).toBeUndefined();
  });

  it("plans a smaller completion for 97,384 + 65,536 > 160,000, and none when the prompt does not fit", () => {
    const plan = planCompletionShrinkRetry({
      breakdown: { promptTokens: 97_384, maxTokens: 65_536, windowTokens: 160_000 },
      modelProfile: profile,
      modelId: "m"
    });
    expect(plan).toBe(160_000 - 97_384 - 2_048);
    expect(
      planCompletionShrinkRetry({
        breakdown: { promptTokens: 159_500, maxTokens: 65_536, windowTokens: 160_000 },
        modelProfile: profile,
        modelId: "m"
      })
    ).toBeUndefined();
    // Asked for no more than fits: shrinking again would change nothing.
    expect(
      planCompletionShrinkRetry({
        breakdown: { promptTokens: 97_384, maxTokens: 8_192, windowTokens: 160_000 },
        modelProfile: profile,
        modelId: "m"
      })
    ).toBeUndefined();
  });
});

// G15: the budget gate re-estimates the whole history every tool-loop turn.
// One per-message owner, memoized by content, means an unchanged message is
// tokenized once per content version.
describe("tokenize once per message version (G15)", () => {
  it("history compaction and the budget gate share one per-message estimate", () => {
    const messages: ProviderMessage[] = [
      { role: "user", content: "Refactor the parser module please." },
      { role: "assistant", content: "Reading it now.", reasoning_content: "plan the read" }
    ];
    const perMessage = messages.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
    expect(estimatePromptTokens(messages, undefined)).toBe(perMessage);
  });

  it("charges an image a flat cost in the per-message estimate too, never its base64", () => {
    const tokens = estimateMessageTokens({
      role: "user",
      content: [
        { type: "text", text: "look" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${"A".repeat(400_000)}` } }
      ]
    });
    expect(tokens).toBeLessThan(2_000);
  });

  it("re-estimating an unchanged history adds no memo entries; a changed message adds one", () => {
    const unique = `turn-${Date.now()}-${Math.random()}`;
    const history: ProviderMessage[] = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `${unique} message ${i} ${"lorem ipsum ".repeat(50)}`
    }));
    const first = estimatePromptTokens(history, undefined);
    const afterFirst = tokenMemoStats().entries;
    // Next turn: request view rebuilds message objects with identical content.
    const rebuilt = history.map((m) => ({ ...m }));
    expect(estimatePromptTokens(rebuilt, undefined)).toBe(first);
    expect(tokenMemoStats().entries).toBe(afterFirst);

    rebuilt.push({ role: "tool", tool_call_id: "c1", content: `${unique} new tool output` });
    estimatePromptTokens(rebuilt, undefined);
    expect(tokenMemoStats().entries).toBe(afterFirst + 1);
  });

  it("memoized counts equal fresh tokenizer counts", () => {
    const message: ProviderMessage = { role: "user", content: `fresh ${Math.random()} text` };
    const expected = countTokens(`user\n${message.content as string}\n\n\n`);
    expect(estimateMessageTokens(message)).toBe(expected);
    expect(estimateMessageTokens({ ...message })).toBe(expected);
  });
});

describe("resolveDesiredTurnMaxTokens", () => {
  const qwen = { toolLoopMaxTokens: 65_536, finalMaxTokens: 32_768 };
  const gemma = { toolLoopMaxTokens: 12_288, finalMaxTokens: 24_576 };

  it("gives a turn that offers tools the larger budget, chat included", () => {
    // Chat used to cap at finalMaxTokens even on tool turns (27B chat: 32k, code: 65k).
    expect(
      resolveDesiredTurnMaxTokens({ modelProfile: qwen, offersTools: true, thinking: true })
    ).toBe(65_536);
    expect(
      resolveDesiredTurnMaxTokens({ modelProfile: gemma, offersTools: true, thinking: false })
    ).toBe(24_576);
  });

  it("floors every thinking turn so reasoning plus a whole write fit", () => {
    expect(
      resolveDesiredTurnMaxTokens({ modelProfile: gemma, offersTools: true, thinking: true })
    ).toBe(THINKING_TURN_MIN_COMPLETION_TOKENS);
    expect(
      resolveDesiredTurnMaxTokens({ modelProfile: gemma, offersTools: false, thinking: false })
    ).toBe(24_576);
  });

  it("never asks for more than the model's stated output limit", () => {
    // A hosted model with a 16k output limit: the thinking floor must not exceed it.
    expect(
      resolveDesiredTurnMaxTokens({
        modelProfile: { ...gemma, outputTokenLimit: 16_384 },
        offersTools: true,
        thinking: true
      })
    ).toBe(16_384);
    // No stated limit (self-hosted Splash over Tailscale): the full budget, no transport cap.
    expect(
      resolveDesiredTurnMaxTokens({ modelProfile: qwen, offersTools: true, thinking: true })
    ).toBe(65_536);
  });

  it("asks a hosted API for the model's own limit, up to the ceiling", () => {
    const ask = (outputTokenLimit: number, provider: string, endpointUrl: string): number =>
      resolveDesiredTurnMaxTokens({
        modelProfile: { ...qwen, outputTokenLimit },
        offersTools: true,
        thinking: true,
        serving: { provider, endpointUrl }
      });
    expect(ask(128_000, "anthropic", "https://api.anthropic.com")).toBe(128_000);
    expect(ask(1_048_576, "moonshot", "https://api.moonshot.ai/v1")).toBe(128_000);
    expect(ask(65_536, "gemini", "https://generativelanguage.googleapis.com")).toBe(65_536);
    // The profile's own budget stands where a bigger request costs something.
    expect(ask(128_000, "openrouter", "https://openrouter.ai/api/v1")).toBe(65_536);
    expect(ask(128_000, "llamacpp", "http://127.0.0.1:8080/v1")).toBe(65_536);
    expect(ask(128_000, "custom", "http://192.168.0.20:8080/v1")).toBe(65_536);
  });

  it("stays a cap: the served window still bounds what is requested", () => {
    const desired = resolveDesiredTurnMaxTokens({
      modelProfile: qwen,
      offersTools: true,
      thinking: true
    });
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: desired,
        modelProfile: { ...qwen } as never,
        promptTokens: 120_000,
        servedContextTokens: 160_000
      })
    ).toBeLessThanOrEqual(160_000 - 120_000);
  });
});

describe("learned output cap", () => {
  const profile = { maxContextTokens: 262_144 } as any;
  beforeEach(() => {
    resetLearnedProviderContextLimit();
    resetLearnedProviderOutputCap();
  });

  it("caps the completion of that model only, leaving the window alone", () => {
    recordProviderOutputCap(16_384, "azure-alias");
    const budget = (modelId: string) =>
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 10_000,
        servedContextTokens: 262_144,
        modelId
      });
    expect(budget("azure-alias")).toBe(16_384);
    expect(budget("other")).toBe(65_536);
    expect(getLearnedProviderContextLimit("azure-alias")).toBeUndefined();
  });

  it("still shrinks under the window when that is the tighter bound", () => {
    recordProviderOutputCap(64_000, "m");
    expect(
      resolveCompletionBudget({
        desiredMaxTokens: 65_536,
        modelProfile: profile,
        promptTokens: 97_384,
        servedContextTokens: 160_000,
        modelId: "m"
      })
    ).toBe(160_000 - 97_384 - 2_048);
  });

  it("plans a retry only when the request asked for more than the cap", () => {
    expect(planOutputCapRetry({ outputCapTokens: 16_384, requestedMaxTokens: 65_536 })).toBe(
      16_384
    );
    expect(
      planOutputCapRetry({ outputCapTokens: 16_384, requestedMaxTokens: 16_384 })
    ).toBeUndefined();
    expect(
      planOutputCapRetry({ outputCapTokens: 16_384, requestedMaxTokens: 8_192 })
    ).toBeUndefined();
  });
});

describe("toolResultRoomTokens", () => {
  it("is what the prompt budget has left after the request, its reply and a useful next reply", () => {
    const roomy = toolResultRoomTokens({
      promptBudgetTokens: 30_000,
      promptTokens: 10_000,
      completionTokens: 500,
      resultCount: 1
    });
    const tight = toolResultRoomTokens({
      promptBudgetTokens: 30_000,
      promptTokens: 26_000,
      completionTokens: 500,
      resultCount: 1
    });
    expect(roomy).toBeGreaterThan(tight);
    expect(roomy).toBeLessThan(30_000 - 10_500);
  });

  it("is shared between a batch's results and never negative", () => {
    const one = toolResultRoomTokens({
      promptBudgetTokens: 30_000,
      promptTokens: 20_000,
      completionTokens: 0,
      resultCount: 1
    });
    const four = toolResultRoomTokens({
      promptBudgetTokens: 30_000,
      promptTokens: 20_000,
      completionTokens: 0,
      resultCount: 4
    });
    expect(four).toBe(Math.floor(one / 4));
    expect(
      toolResultRoomTokens({
        promptBudgetTokens: 30_000,
        promptTokens: 40_000,
        completionTokens: 0,
        resultCount: 1
      })
    ).toBe(0);
  });
});
