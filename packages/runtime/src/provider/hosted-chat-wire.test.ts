import { describe, expect, it } from "vitest";

import { unwrapRoutedModelId } from "../models/model-identity.js";
import { applyHostedChatWire } from "./hosted-chat-wire.js";
import type { RemoteWirePolicy } from "./remote-wire-policy.js";

const CAPABILITIES = {
  acceptedTopLevelFields: ["model", "messages", "tools", "tool_choice", "stream"],
  parameterMappings: {},
  reasoningEffortWithTools: "allowed" as const,
  dropParamsOnUnprocessable: []
};

const FULL: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...CAPABILITIES
};

const NATIVE_THINKING: RemoteWirePolicy = {
  ...FULL,
  acceptedTopLevelFields: [...FULL.acceptedTopLevelFields, "thinking", "reasoning_split"]
};

const OPENROUTER: RemoteWirePolicy = {
  ...FULL,
  acceptedTopLevelFields: [...FULL.acceptedTopLevelFields, "reasoning"]
};

const GEMINI: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: false,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...CAPABILITIES
};

const GROQ: RemoteWirePolicy = {
  allowStreamOptions: true,
  allowPresencePenalty: false,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...CAPABILITIES
};

const FIREWORKS: RemoteWirePolicy = {
  allowStreamOptions: false,
  allowPresencePenalty: true,
  allowReasoningEffort: true,
  allowToolChoiceRequired: false,
  forwardEnableThinking: false,
  ...CAPABILITIES
};

describe("unwrapRoutedModelId", () => {
  it("strips OpenRouter author prefixes and Databricks serving-host prefixes", () => {
    expect(unwrapRoutedModelId("openai/gpt-5.6-luna")).toBe("gpt-5.6-luna");
    expect(unwrapRoutedModelId("gpt-4.1")).toBe("gpt-4.1");
    expect(unwrapRoutedModelId("databricks-gpt-5-6-luna")).toBe("gpt-5-6-luna");
  });
});

describe("applyHostedChatWire", () => {
  it("applies OpenAI reasoning wire for openai + openrouter openai/*", () => {
    const openaiBody: Record<string, unknown> = {
      max_tokens: 2048,
      temperature: 0.7
    };
    const effort = applyHostedChatWire({
      payload: openaiBody,
      provider: "openai",
      modelId: "gpt-5.6-luna",
      hostPolicy: FULL,
      reasoningEffort: "low"
    });
    expect(openaiBody.max_completion_tokens).toBe(2048);
    expect(openaiBody.max_tokens).toBeUndefined();
    expect(openaiBody.temperature).toBeUndefined();
    expect(effort).toBe("low");

    const withTools: Record<string, unknown> = {
      tools: [{ type: "function", function: { name: "web_search" } }],
      max_tokens: 1024
    };
    expect(
      applyHostedChatWire({
        payload: withTools,
        provider: "openai",
        modelId: "gpt-5.6-luna",
        hostPolicy: FULL,
        reasoningEffort: "low"
      })
    ).toBe("none");

    const routed: Record<string, unknown> = { max_tokens: 512, temperature: 0.2 };
    applyHostedChatWire({
      payload: routed,
      provider: "openrouter",
      modelId: "openai/gpt-5.6-luna",
      hostPolicy: FULL,
      reasoningEffort: "medium"
    });
    expect(routed.max_completion_tokens).toBe(512);
    expect(routed.temperature).toBeUndefined();
  });

  it("treats Databricks-prefixed GPT-5.6 as the OpenAI family on custom hosts", () => {
    const body: Record<string, unknown> = {
      tools: [{ type: "function", function: { name: "lookup" } }],
      max_tokens: 2048,
      temperature: 0.4
    };
    const effort = applyHostedChatWire({
      payload: body,
      provider: "custom",
      modelId: "databricks-gpt-5-6-luna",
      hostPolicy: FULL,
      reasoningEffort: "high",
      enableThinking: true,
      maySendReasoningControls: true
    });
    expect(body.max_completion_tokens).toBe(2048);
    expect(body.max_tokens).toBeUndefined();
    expect(body.temperature).toBeUndefined();
    expect(effort).toBe("none");
  });

  it("does not apply OpenAI max_completion_tokens remap on Fireworks", () => {
    const body: Record<string, unknown> = { max_tokens: 1024, temperature: 0.5 };
    applyHostedChatWire({
      payload: body,
      provider: "fireworks",
      modelId: "accounts/fireworks/models/llama-v3p1-8b-instruct",
      hostPolicy: FIREWORKS
    });
    expect(body.max_tokens).toBe(1024);
    expect(body.max_completion_tokens).toBeUndefined();
  });

  it("shapes DeepSeek thinking + effort per official V4 docs", () => {
    const body: Record<string, unknown> = {
      max_tokens: 8000,
      temperature: 0.7,
      top_p: 0.9
    };
    const effort = applyHostedChatWire({
      payload: body,
      provider: "deepseek",
      modelId: "deepseek-v4-pro",
      hostPolicy: NATIVE_THINKING,
      reasoningEffort: "xhigh",
      enableThinking: true
    });
    expect(body.thinking).toEqual({ type: "enabled" });
    expect(effort).toBe("max");
    expect(body.temperature).toBeUndefined();

    const disabled: Record<string, unknown> = {};
    const off = applyHostedChatWire({
      payload: disabled,
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      hostPolicy: NATIVE_THINKING,
      reasoningEffort: "none",
      enableThinking: false
    });
    expect(disabled.thinking).toEqual({ type: "disabled" });
    expect(off).toBeUndefined();

    const defaulted: Record<string, unknown> = { temperature: 0.5 };
    const unset = applyHostedChatWire({
      payload: defaulted,
      provider: "deepseek",
      modelId: "deepseek-v4-pro",
      hostPolicy: NATIVE_THINKING,
      enableThinking: true
    });
    // No explicit effort → leave DeepSeek server defaults alone.
    expect(defaulted.thinking).toBeUndefined();
    expect(defaulted.temperature).toBe(0.5);
    expect(unset).toBeUndefined();
  });

  it("shapes Azure DeepSeek-family like native DeepSeek, OpenRouter via reasoning object", () => {
    const azureBody: Record<string, unknown> = {
      max_tokens: 4000,
      temperature: 0.6
    };
    const azureEffort = applyHostedChatWire({
      payload: azureBody,
      provider: "azure",
      modelId: "DeepSeek-V4-Flash",
      hostPolicy: NATIVE_THINKING,
      reasoningEffort: "high",
      enableThinking: true
    });
    expect(azureBody.thinking).toEqual({ type: "enabled" });
    expect(azureEffort).toBe("high");
    expect(azureBody.temperature).toBeUndefined();

    const routed: Record<string, unknown> = { temperature: 0.4 };
    const routedEffort = applyHostedChatWire({
      payload: routed,
      provider: "openrouter",
      modelId: "deepseek/deepseek-v4-flash",
      hostPolicy: OPENROUTER,
      reasoningEffort: "low",
      enableThinking: true
    });
    expect(routed.thinking).toBeUndefined();
    expect(routed.reasoning).toEqual({ effort: "low" });
    expect(routedEffort).toBeUndefined();
    expect(routed.temperature).toBeUndefined();
  });

  it("includes the OpenRouter reasoning channel for DeepSeek Flash when thinking is on without graded effort", () => {
    const body: Record<string, unknown> = {};
    applyHostedChatWire({
      payload: body,
      provider: "openrouter",
      modelId: "deepseek/deepseek-v4-flash-0731",
      hostPolicy: OPENROUTER,
      enableThinking: true
    });
    expect(body.reasoning).toEqual({});
    expect(body.thinking).toBeUndefined();
  });

  it("keeps DeepSeek low effort as low (does not escalate to high)", () => {
    const body: Record<string, unknown> = {};
    const effort = applyHostedChatWire({
      payload: body,
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      hostPolicy: NATIVE_THINKING,
      reasoningEffort: "low",
      enableThinking: true
    });
    expect(body.thinking).toEqual({ type: "enabled" });
    expect(effort).toBe("low");
  });

  it("forwards Gemini reasoning_effort — the host maps it to thinking_level/budget", () => {
    // Aligned with the end-to-end gateway test and the module doc header:
    // Gemini OpenAI-compat supports reasoning_effort, so a requested effort is
    // forwarded regardless of the local-model profile gate (like deepseek/xai/
    // groq/…). Gating it on maySendReasoningControls silently dropped a
    // user-requested effort.
    const body: Record<string, unknown> = { presence_penalty: 1.5 };
    expect(
      applyHostedChatWire({
        payload: body,
        provider: "gemini",
        modelId: "gemini-2.5-flash",
        hostPolicy: GEMINI,
        reasoningEffort: "low",
        maySendReasoningControls: false
      })
    ).toBe("low");
    expect(body.presence_penalty).toBeUndefined();

    expect(
      applyHostedChatWire({
        payload: {},
        provider: "gemini",
        modelId: "gemini-2.5-flash",
        hostPolicy: GEMINI,
        reasoningEffort: "low",
        maySendReasoningControls: true
      })
    ).toBe("low");

    // No requested effort → omit the field (nothing to forward).
    expect(
      applyHostedChatWire({
        payload: {},
        provider: "gemini",
        modelId: "gemini-2.5-flash",
        hostPolicy: GEMINI,
        maySendReasoningControls: true
      })
    ).toBeUndefined();
  });

  it("forwards enable_thinking on Dashscope-compat host policies", () => {
    const dash: RemoteWirePolicy = { ...FULL, forwardEnableThinking: true };
    const body: Record<string, unknown> = {};
    applyHostedChatWire({
      payload: body,
      provider: "custom",
      modelId: "qwen/deepseek-v4-flash-0731",
      hostPolicy: dash,
      enableThinking: true
    });
    expect(body.enable_thinking).toBe(true);
  });

  it("forwards enable_thinking on aggregators only for Qwen, not GPT", () => {
    const aggregator: RemoteWirePolicy = {
      ...FULL,
      acceptedTopLevelFields: [
        ...FULL.acceptedTopLevelFields,
        "thinking",
        "reasoning",
        "enable_thinking"
      ]
    };
    const gpt: Record<string, unknown> = {};
    applyHostedChatWire({
      payload: gpt,
      provider: "custom",
      modelId: "openai/gpt-4.1",
      hostPolicy: aggregator,
      enableThinking: true
    });
    expect(gpt.enable_thinking).toBeUndefined();

    const qwen: Record<string, unknown> = {};
    applyHostedChatWire({
      payload: qwen,
      provider: "custom",
      modelId: "qwen3.5-plus",
      hostPolicy: aggregator,
      enableThinking: true
    });
    expect(qwen.enable_thinking).toBe(true);
  });

  it("applies OpenAI family shaping for gpt-5 on Together", () => {
    const body: Record<string, unknown> = { max_tokens: 2048, temperature: 0.5 };
    applyHostedChatWire({
      payload: body,
      provider: "together",
      modelId: "openai/gpt-5.6-luna",
      hostPolicy: FULL,
      reasoningEffort: "medium",
      maySendReasoningControls: true
    });
    expect(body.max_completion_tokens).toBe(2048);
    expect(body.max_tokens).toBeUndefined();
  });

  it("strips xAI reasoning-model sampling and remaps max_tokens", () => {
    const body: Record<string, unknown> = {
      max_tokens: 4096,
      presence_penalty: 1,
      stop: ["\n"]
    };
    const effort = applyHostedChatWire({
      payload: body,
      provider: "xai",
      modelId: "grok-4.5",
      hostPolicy: FULL,
      reasoningEffort: "low"
    });
    expect(body.max_completion_tokens).toBe(4096);
    expect(body.presence_penalty).toBeUndefined();
    expect(body.stop).toBeUndefined();
    expect(effort).toBe("low");
  });

  it("sends reasoning_effort on grok-4.6", () => {
    const body: Record<string, unknown> = { max_tokens: 2048 };
    const effort = applyHostedChatWire({
      payload: body,
      provider: "xai",
      modelId: "grok-4.6",
      hostPolicy: FULL,
      reasoningEffort: "high"
    });
    expect(body.max_completion_tokens).toBe(2048);
    expect(effort).toBe("high");
  });

  it("remaps Kimi K3 / GLM-5.3 hosted effort even when the local profile omits controls", () => {
    expect(
      applyHostedChatWire({
        payload: {},
        provider: "custom",
        modelId: "kimi-k3",
        hostPolicy: FULL,
        reasoningEffort: "none",
        enableThinking: false,
        maySendReasoningControls: false
      })
    ).toBe("low");

    const glm: Record<string, unknown> = {};
    const glmEffort = applyHostedChatWire({
      payload: glm,
      provider: "custom",
      modelId: "glm-5.3",
      hostPolicy: { ...FULL, acceptedTopLevelFields: [...FULL.acceptedTopLevelFields, "thinking"] },
      reasoningEffort: "none",
      enableThinking: false,
      maySendReasoningControls: false
    });
    expect(glm.thinking).toEqual({ type: "enabled" });
    expect(glmEffort).toBe("low");
  });

  it("maps Groq reasoning_effort by model family and strips penalties", () => {
    const qwen: Record<string, unknown> = { presence_penalty: 1, n: 2 };
    expect(
      applyHostedChatWire({
        payload: qwen,
        provider: "groq",
        modelId: "qwen/qwen3-32b",
        hostPolicy: GROQ,
        reasoningEffort: "high"
      })
    ).toBe("default");
    expect(qwen.presence_penalty).toBeUndefined();
    expect(qwen.n).toBeUndefined();

    const oss: Record<string, unknown> = {};
    expect(
      applyHostedChatWire({
        payload: oss,
        provider: "groq",
        modelId: "openai/gpt-oss-120b",
        hostPolicy: GROQ,
        reasoningEffort: "minimal"
      })
    ).toBe("low");
  });

  it("allows Gemini reasoning_effort and strips presence_penalty", () => {
    const body: Record<string, unknown> = { presence_penalty: 1.5 };
    const effort = applyHostedChatWire({
      payload: body,
      provider: "gemini",
      modelId: "gemini-2.5-flash",
      hostPolicy: GEMINI,
      reasoningEffort: "low",
      maySendReasoningControls: true
    });
    expect(body.presence_penalty).toBeUndefined();
    expect(effort).toBe("low");
  });

  it("only sends Mistral reasoning_effort on Small/Medium families", () => {
    expect(
      applyHostedChatWire({
        payload: {},
        provider: "mistral",
        modelId: "mistral-small-latest",
        hostPolicy: FULL,
        reasoningEffort: "high"
      })
    ).toBe("high");
    expect(
      applyHostedChatWire({
        payload: {},
        provider: "mistral",
        modelId: "codestral-latest",
        hostPolicy: FULL,
        reasoningEffort: "high"
      })
    ).toBeUndefined();
  });
});

describe("applyHostedChatWire — OpenAI generations by number", () => {
  it("remaps the token limit for unseen generations on every OpenAI-hosting provider", () => {
    for (const [provider, modelId] of [
      ["azure", "gpt-6-luna"],
      ["openai", "gpt-7"],
      ["openrouter", "openai/gpt-6-chat"],
      ["together", "o5-mini"],
      ["custom", "databricks-gpt-6-luna"]
    ] as const) {
      const payload: Record<string, unknown> = { max_tokens: 900 };
      applyHostedChatWire({ payload, provider, modelId, hostPolicy: FULL });
      expect(payload, `${provider}/${modelId}`).toEqual({ max_completion_tokens: 900 });
    }
  });

  it("keeps max_tokens on earlier generations and on Fireworks", () => {
    for (const [provider, modelId] of [
      ["openai", "gpt-4.1"],
      ["openai", "gpt-4o"],
      ["custom", "gpt-oss-120b"],
      ["fireworks", "gpt-6-luna"]
    ] as const) {
      const payload: Record<string, unknown> = { max_tokens: 900 };
      applyHostedChatWire({ payload, provider, modelId, hostPolicy: FULL });
      expect(payload, `${provider}/${modelId}`).toEqual({ max_tokens: 900 });
    }
  });
});

describe("applyHostedChatWire — dispatch on the live host", () => {
  const request = (): Record<string, unknown> => ({
    max_tokens: 800,
    presence_penalty: 0.4,
    frequency_penalty: 0.2,
    logprobs: true,
    temperature: 0.5
  });

  it.each([
    ["groq", "custom:slot-a", "https://api.groq.com/openai/v1", "openai/gpt-oss-20b", GROQ],
    ["xai", "custom", "https://api.x.ai/v1", "grok-4", FULL]
  ] as const)(
    "shapes a custom slot on %s like the named provider",
    (named, slot, url, modelId, hostPolicy) => {
      const viaNamed = request();
      const viaSlot = request();
      const namedEffort = applyHostedChatWire({
        payload: viaNamed,
        provider: named,
        baseUrl: url,
        modelId,
        hostPolicy,
        reasoningEffort: "high"
      });
      const slotEffort = applyHostedChatWire({
        payload: viaSlot,
        provider: slot,
        baseUrl: url,
        modelId,
        hostPolicy,
        reasoningEffort: "high"
      });
      expect(viaSlot).toEqual(viaNamed);
      expect(slotEffort).toBe(namedEffort);
      expect(viaSlot.frequency_penalty).toBeUndefined();
    }
  );

  it("falls back to the provider id when the URL names no known host", () => {
    const payload = request();
    applyHostedChatWire({
      payload,
      provider: "xai",
      baseUrl: "https://llm.internal.example/v1",
      modelId: "grok-4",
      hostPolicy: FULL
    });
    expect(payload.max_completion_tokens).toBe(800);
  });
});
