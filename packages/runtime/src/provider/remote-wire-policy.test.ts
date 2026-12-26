import { describe, expect, it } from "vitest";

import { resolveRemoteWirePolicy } from "./remote-wire-policy.js";
import { coerceWireToolChoice } from "./wire-policy-application.js";
import {
  extractRejectedParameterName,
  extractRejectedParameterRename,
  resolveUnprocessableDropParameter,
  resolveUnprocessableRename
} from "./wire-rejection.js";
import { modelRequiresMaxCompletionTokens } from "./openai-chat-wire.js";
import { buildProviderPayload } from "./openai-request-build.js";
import { validateProviderRequest } from "./openai-request-validate.js";

function assertHostedPayloadValid(
  body: ReturnType<typeof buildProviderPayload>,
  args: { provider: string; baseUrl: string; modelId: string }
): void {
  const policy = resolveRemoteWirePolicy({
    provider: args.provider,
    baseUrl: args.baseUrl,
    modelId: args.modelId
  });
  expect(policy).not.toBeNull();
  expect(
    validateProviderRequest(body, {
      provider: args.provider,
      model: args.modelId,
      allowedFields: policy!.acceptedTopLevelFields,
      reasoningEffortWithTools: policy!.reasoningEffortWithTools
    })
  ).toEqual([]);
}

describe("resolveRemoteWirePolicy", () => {
  it("returns null for loopback so local extensions stay on the wire", () => {
    expect(
      resolveRemoteWirePolicy({ provider: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" })
    ).toBeNull();
    expect(
      resolveRemoteWirePolicy({ provider: "ollama", baseUrl: "http://localhost:11434/v1" })
    ).toBeNull();
    expect(
      resolveRemoteWirePolicy({
        provider: "lmstudio",
        baseUrl: "http://192.168.1.20:1234/v1"
      })
    ).toBeNull();
  });

  it("uses Gemini OpenAI-compat allowlist (stream + effort, no presence_penalty)", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai"
      })
    ).toMatchObject({
      allowStreamOptions: true,
      allowPresencePenalty: false,
      allowReasoningEffort: true,
      allowToolChoiceRequired: false,
      forwardEnableThinking: false
    });

    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai"
      })
    ).toMatchObject({
      allowStreamOptions: true,
      allowPresencePenalty: false,
      allowReasoningEffort: true,
      allowToolChoiceRequired: false
    });
  });

  it("disables stream_options for Fireworks", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "fireworks",
        baseUrl: "https://api.fireworks.ai/inference/v1"
      })
    ).toMatchObject({
      allowStreamOptions: false,
      allowPresencePenalty: true,
      allowReasoningEffort: true,
      allowToolChoiceRequired: false,
      forwardEnableThinking: false
    });
  });

  it("disables presence_penalty for Groq", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "groq",
        baseUrl: "https://api.groq.com/openai/v1"
      })
    ).toMatchObject({
      allowPresencePenalty: false,
      allowReasoningEffort: true,
      allowToolChoiceRequired: false
    });
  });

  it("keeps full OpenAI-compat fields for OpenAI / OpenRouter / DeepSeek / xAI / Mistral", () => {
    for (const provider of ["openai", "openrouter", "deepseek", "xai", "mistral"] as const) {
      const policy = resolveRemoteWirePolicy({
        provider,
        baseUrl:
          provider === "openai"
            ? "https://api.openai.com/v1"
            : provider === "openrouter"
              ? "https://openrouter.ai/api/v1"
              : provider === "deepseek"
                ? "https://api.deepseek.com"
                : provider === "xai"
                  ? "https://api.x.ai/v1"
                  : "https://api.mistral.ai/v1"
      });
      expect(policy?.allowStreamOptions).toBe(true);
      expect(policy?.allowPresencePenalty).toBe(true);
      expect(policy?.allowReasoningEffort).toBe(true);
      expect(policy?.allowToolChoiceRequired).toBe(false);
    }
  });

  it("accepts host dialect fields the hosted wire may emit", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "deepseek",
        baseUrl: "https://api.deepseek.com",
        modelId: "deepseek-v4-pro"
      })?.acceptedTopLevelFields
    ).toContain("thinking");

    expect(
      resolveRemoteWirePolicy({
        provider: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        modelId: "deepseek/deepseek-v4-pro-0813"
      })?.acceptedTopLevelFields
    ).toContain("reasoning");

    expect(
      resolveRemoteWirePolicy({
        provider: "azure",
        baseUrl: "https://example.openai.azure.com",
        modelId: "DeepSeek-V4-Flash"
      })?.acceptedTopLevelFields
    ).toContain("thinking");
  });

  it("allows thinking dialect fields on Moonshot / Z.AI / MiniMax custom URLs", () => {
    for (const baseUrl of [
      "https://api.moonshot.ai/v1",
      "https://api.z.ai/api/paas/v4",
      "https://api.minimax.io/v1"
    ]) {
      const policy = resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl
      });
      expect(policy?.acceptedTopLevelFields, baseUrl).toContain("thinking");
    }
  });

  it("disallows tool_choice required on custom hosted proxies (EdenAI / Dashscope class)", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://api.edenai.run/v3"
      })
    ).toMatchObject({
      allowToolChoiceRequired: false,
      forwardEnableThinking: false
    });
  });

  it("does not treat EdenAI as Dashscope (enable_thinking is Aliyun-only)", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://api.edenai.run/v3"
      })
    ).toMatchObject({
      forwardEnableThinking: false
    });
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1"
      })
    ).toMatchObject({
      forwardEnableThinking: true
    });
  });

  it("uses strict Chat Completions allowlists for Cerebras / NIM hosts", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://api.cerebras.ai/v1"
      })
    ).toMatchObject({
      allowStreamOptions: false,
      allowPresencePenalty: false
    });
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://integrate.api.nvidia.com/v1"
      })
    ).toMatchObject({
      allowStreamOptions: false,
      allowPresencePenalty: false
    });
  });

  it("classifies custom OpenAI-compat URLs by host, not by the Custom provider type", () => {
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://openrouter.ai/api/v1"
      })?.acceptedTopLevelFields
    ).toContain("reasoning");
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://api.groq.com/openai/v1"
      })
    ).toMatchObject({ allowPresencePenalty: false });
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://api.openai.com/v1"
      })?.acceptedTopLevelFields
    ).not.toContain("enable_thinking");
    expect(
      resolveRemoteWirePolicy({
        provider: "custom",
        baseUrl: "https://example.openai.azure.com"
      })?.acceptedTopLevelFields
    ).toContain("thinking");
  });

  it("allows dialect extras on aggregators without forwarding Aliyun enable_thinking", () => {
    for (const baseUrl of [
      "https://api.edenai.run/v3",
      "https://api.portkey.ai/v1",
      "https://api.deepinfra.com/v1/openai",
      "https://models.github.ai/inference"
    ]) {
      const policy = resolveRemoteWirePolicy({ provider: "custom", baseUrl });
      expect(policy?.forwardEnableThinking, baseUrl).toBe(false);
      expect(policy?.acceptedTopLevelFields, baseUrl).toEqual(
        expect.arrayContaining(["thinking", "reasoning", "enable_thinking"])
      );
    }
  });
});

describe("coerceWireToolChoice", () => {
  const hosted = resolveRemoteWirePolicy({
    provider: "custom",
    baseUrl: "https://api.edenai.run/v3"
  });

  it("coerces required → auto on hosted policies (OpenCode shape)", () => {
    expect(coerceWireToolChoice("required", hosted)).toBe("auto");
    expect(coerceWireToolChoice("required", hosted, { enableThinking: true })).toBe("auto");
  });

  it("keeps required on hosted when thinking is explicitly off", () => {
    expect(coerceWireToolChoice("required", hosted, { enableThinking: false })).toBe("required");
  });

  it("keeps required on loopback so forced-tool-mode still works locally", () => {
    expect(coerceWireToolChoice("required", null)).toBe("required");
  });

  it("leaves auto and none unchanged", () => {
    expect(coerceWireToolChoice("auto", hosted)).toBe("auto");
    expect(coerceWireToolChoice("none", hosted)).toBe("none");
  });
});

describe("buildProviderPayload tool_choice coercion", () => {
  const tools = [
    {
      type: "function" as const,
      function: { name: "workspace_read", parameters: { type: "object", properties: {} } }
    }
  ];

  it("does not send tool_choice required to hosted custom providers", () => {
    const body = buildProviderPayload(
      {
        model: "qwen/deepseek-v4-flash-0731",
        messages: [{ role: "user", content: "review this" }],
        tools,
        tool_choice: "required",
        enable_thinking: true
      },
      true,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );
    expect(body.tool_choice).toBe("auto");
    expect(body.enable_thinking).toBeUndefined();
  });

  it("keeps tool_choice required on hosted when thinking is off", () => {
    const body = buildProviderPayload(
      {
        model: "qwen/deepseek-v4-flash-0731",
        messages: [{ role: "user", content: "review this" }],
        tools,
        tool_choice: "required",
        enable_thinking: false
      },
      true,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );
    expect(body.tool_choice).toBe("required");
    expect(body.enable_thinking).toBeUndefined();
  });

  it("preserves tool_choice required on loopback", () => {
    const body = buildProviderPayload(
      {
        model: "qwen3.6-4b",
        messages: [{ role: "user", content: "edit" }],
        tools,
        tool_choice: "required",
        enable_thinking: true
      },
      true,
      { provider: "lmstudio", baseUrl: "http://127.0.0.1:1234/v1" }
    );
    expect(body.tool_choice).toBe("required");
  });

  it("accepts OpenRouter DeepSeek Think High (reasoning object on the wire)", () => {
    const modelId = "deepseek/deepseek-v4-pro-0813";
    const body = buildProviderPayload(
      {
        model: modelId,
        messages: [{ role: "user", content: "build a portfolio" }],
        tools,
        enable_thinking: true,
        reasoning_effort: "high"
      },
      true,
      { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }
    );
    const wire = body as Record<string, unknown>;
    expect(wire.reasoning).toEqual({ effort: "high" });
    expect(wire.reasoning_effort).toBeUndefined();
    assertHostedPayloadValid(body, {
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      modelId
    });
  });

  it("accepts native DeepSeek Think High (thinking object on the wire)", () => {
    const modelId = "deepseek-v4-pro";
    const body = buildProviderPayload(
      {
        model: modelId,
        messages: [{ role: "user", content: "build a portfolio" }],
        tools,
        enable_thinking: true,
        reasoning_effort: "high"
      },
      true,
      { provider: "deepseek", baseUrl: "https://api.deepseek.com" }
    );
    const wire = body as Record<string, unknown>;
    expect(wire.thinking).toEqual({ type: "enabled" });
    expect(wire.reasoning_effort).toBe("high");
    assertHostedPayloadValid(body, {
      provider: "deepseek",
      baseUrl: "https://api.deepseek.com",
      modelId
    });
  });

  it("does not send Aliyun enable_thinking on EdenAI OpenAI/Claude routes", () => {
    const body = buildProviderPayload(
      {
        model: "openai/gpt-4.1",
        messages: [{ role: "user", content: "hi" }],
        enable_thinking: true
      },
      false,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );
    const wire = body as Record<string, unknown>;
    expect(wire.enable_thinking).toBeUndefined();
    expect(wire.thinking).toBeUndefined();
    assertHostedPayloadValid(body, {
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3",
      modelId: "openai/gpt-4.1"
    });
  });

  it("still forwards enable_thinking for Qwen on EdenAI", () => {
    const body = buildProviderPayload(
      {
        model: "qwen/qwen3.5-plus",
        messages: [{ role: "user", content: "hi" }],
        enable_thinking: true
      },
      false,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );
    expect((body as Record<string, unknown>).enable_thinking).toBe(true);
    assertHostedPayloadValid(body, {
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3",
      modelId: "qwen/qwen3.5-plus"
    });
  });

  it("emits DeepSeek thinking on EdenAI without Aliyun enable_thinking", () => {
    const body = buildProviderPayload(
      {
        model: "deepseek/deepseek-v4-pro",
        messages: [{ role: "user", content: "hi" }],
        enable_thinking: true,
        reasoning_effort: "high"
      },
      false,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );
    const wire = body as Record<string, unknown>;
    expect(wire.thinking).toEqual({ type: "enabled" });
    expect(wire.enable_thinking).toBeUndefined();
    assertHostedPayloadValid(body, {
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3",
      modelId: "deepseek/deepseek-v4-pro"
    });
  });

  it("uses OpenRouter reasoning when Custom points at openrouter.ai", () => {
    const modelId = "deepseek/deepseek-v4-pro-0813";
    const body = buildProviderPayload(
      {
        model: modelId,
        messages: [{ role: "user", content: "hi" }],
        enable_thinking: true,
        reasoning_effort: "high"
      },
      false,
      { provider: "custom", baseUrl: "https://openrouter.ai/api/v1" }
    );
    const wire = body as Record<string, unknown>;
    expect(wire.reasoning).toEqual({ effort: "high" });
    expect(wire.thinking).toBeUndefined();
    assertHostedPayloadValid(body, {
      provider: "custom",
      baseUrl: "https://openrouter.ai/api/v1",
      modelId
    });
  });
});

describe("modelRequiresMaxCompletionTokens", () => {
  it("detects GPT-5 / o-series aliases including gpt-5.6-luna", () => {
    expect(modelRequiresMaxCompletionTokens("gpt-5.6-luna")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("openai/gpt-5.6-luna")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("databricks-gpt-5-6-luna")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("gpt-5.6-sol")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("gpt-5")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("gpt-5-chat-latest")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("o3")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("o3-mini")).toBe(true);
    expect(modelRequiresMaxCompletionTokens("gpt-4.1")).toBe(false);
    expect(modelRequiresMaxCompletionTokens("gpt-4o")).toBe(false);
    expect(modelRequiresMaxCompletionTokens("qwen3.6-35b-a3b")).toBe(false);
  });
});

describe("model-keyed wire capabilities", () => {
  it("marks routed GPT-5 tool reasoning as none-only and maps max tokens", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3",
      modelId: "openai/gpt-5.6-luna"
    });
    expect(policy?.reasoningEffortWithTools).toBe("none_only");
    expect(policy?.parameterMappings).toEqual({ max_tokens: "max_completion_tokens" });
  });

  it("marks Databricks-prefixed GPT-5.6 the same as routed openai/* ids", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "custom",
      baseUrl: "https://adb-123.azuredatabricks.net/serving-endpoints",
      modelId: "databricks-gpt-5-6-luna"
    });
    expect(policy?.reasoningEffortWithTools).toBe("none_only");
    expect(policy?.parameterMappings).toEqual({ max_tokens: "max_completion_tokens" });
  });

  it("only extracts 422 parameters present in the capability drop list", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3"
    })!;
    const error = Object.assign(new Error("unprocessable"), {
      status: 422,
      providerBody: JSON.stringify({ error: { param: "temperature" } })
    });
    expect(resolveUnprocessableDropParameter(error, policy)).toBe("temperature");
    const unknown = Object.assign(new Error("unprocessable"), {
      status: 422,
      providerBody: JSON.stringify({ error: { param: "messages" } })
    });
    expect(resolveUnprocessableDropParameter(unknown, policy)).toBeUndefined();
  });

  it("drops named unsupported fields from HTTP 400 aggregator bodies", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "custom",
      baseUrl: "https://api.edenai.run/v3"
    })!;
    const litellm = Object.assign(new Error("bad request"), {
      status: 400,
      providerBody: JSON.stringify({
        error: {
          message:
            "litellm.UnsupportedParamsError: gpt-4 does not support parameters: ['enable_thinking']"
        }
      })
    });
    expect(resolveUnprocessableDropParameter(litellm, policy)).toBe("enable_thinking");

    const openaiShape = Object.assign(new Error("bad request"), {
      status: 400,
      providerBody: JSON.stringify({
        error: { message: "Unknown parameter: 'thinking'.", param: "thinking" }
      })
    });
    expect(resolveUnprocessableDropParameter(openaiShape, policy)).toBe("thinking");
  });
});

describe("extractRejectedParameterName", () => {
  it("reads LiteLLM / OpenAI / pydantic rejection shapes", () => {
    expect(
      extractRejectedParameterName(
        JSON.stringify({
          error: { message: "does not support parameters: ['reasoning_effort', 'top_k']" }
        })
      )
    ).toBe("reasoning_effort");
    expect(extractRejectedParameterName("Unsupported parameter: 'parallel_tool_calls'")).toBe(
      "parallel_tool_calls"
    );
    expect(extractRejectedParameterName(JSON.stringify({ loc: ["body", "stream_options"] }))).toBe(
      "stream_options"
    );
  });
});

const AZURE_MAX_TOKENS_BODY = JSON.stringify({
  error: {
    message:
      "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
    type: "invalid_request_error",
    param: "max_tokens",
    code: "unsupported_parameter"
  }
});

describe("wire policy for unseen OpenAI generations", () => {
  it("maps the token limit and demands effort none with tools from the generation number", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "azure",
      baseUrl: "https://example.openai.azure.com/openai/v1",
      modelId: "gpt-6-luna"
    });
    expect(policy?.parameterMappings).toEqual({ max_tokens: "max_completion_tokens" });
    expect(policy?.reasoningEffortWithTools).toBe("none_only");
    const oSeries = resolveRemoteWirePolicy({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      modelId: "o5-mini"
    });
    expect(oSeries?.parameterMappings).toEqual({ max_tokens: "max_completion_tokens" });
    expect(oSeries?.reasoningEffortWithTools).toBe("allowed");
    const earlier = resolveRemoteWirePolicy({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      modelId: "gpt-4.1"
    });
    expect(earlier?.parameterMappings).toEqual({});
  });

  it("sends max_completion_tokens and no max_tokens for gpt-6-luna on Azure", () => {
    for (const modelId of ["gpt-6-luna", "gpt-6-chat", "o5-mini"]) {
      const body = buildProviderPayload(
        { model: modelId, messages: [{ role: "user", content: "hi" }], max_tokens: 1024 },
        true,
        { provider: "azure", baseUrl: "https://example.openai.azure.com/openai/v1" }
      ) as Record<string, unknown>;
      expect(body.max_completion_tokens, modelId).toBe(1024);
      expect("max_tokens" in body, modelId).toBe(false);
      assertHostedPayloadValid(body as ReturnType<typeof buildProviderPayload>, {
        provider: "azure",
        baseUrl: "https://example.openai.azure.com/openai/v1",
        modelId
      });
    }
  });
});

describe("extractRejectedParameterRename", () => {
  it("reads the exact Azure token-limit rejection", () => {
    expect(extractRejectedParameterRename(AZURE_MAX_TOKENS_BODY)).toEqual({
      from: "max_tokens",
      to: "max_completion_tokens"
    });
  });

  it("reads the field from error.param when the message only names the replacement", () => {
    expect(
      extractRejectedParameterRename(
        JSON.stringify({
          error: {
            param: "max_tokens",
            message: "This model needs 'x'. Use 'max_completion_tokens' instead."
          }
        })
      )
    ).toEqual({ from: "max_tokens", to: "max_completion_tokens" });
  });

  it("reads plain-text bodies and the reverse spelling", () => {
    expect(
      extractRejectedParameterRename(
        "Unsupported parameter: 'max_completion_tokens'. Use 'max_tokens' instead."
      )
    ).toEqual({ from: "max_completion_tokens", to: "max_tokens" });
  });

  it("never renames outside the token-limit allowlist", () => {
    expect(
      extractRejectedParameterRename("Unsupported parameter: 'temperature'. Use 'top_p' instead.")
    ).toBeUndefined();
    expect(
      extractRejectedParameterRename(
        "Unsupported parameter: 'messages'. Use 'max_completion_tokens' instead."
      )
    ).toBeUndefined();
    expect(extractRejectedParameterRename("Unsupported parameter: 'max_tokens'")).toBeUndefined();
  });

  it("only reads a 400/422 provider error", () => {
    const rejected = Object.assign(new Error("bad request"), {
      status: 400,
      providerBody: AZURE_MAX_TOKENS_BODY
    });
    expect(resolveUnprocessableRename(rejected)).toEqual({
      from: "max_tokens",
      to: "max_completion_tokens"
    });
    expect(resolveUnprocessableRename(Object.assign(rejected, { status: 500 }))).toBeUndefined();
    expect(resolveUnprocessableRename("nope")).toBeUndefined();
  });

  it("is not mistaken for a droppable field", () => {
    const policy = resolveRemoteWirePolicy({
      provider: "azure",
      baseUrl: "https://example.openai.azure.com/openai/v1",
      modelId: "my-coder"
    })!;
    const rejected = Object.assign(new Error("bad request"), {
      status: 400,
      providerBody: AZURE_MAX_TOKENS_BODY
    });
    expect(resolveUnprocessableDropParameter(rejected, policy)).toBeUndefined();
  });
});
