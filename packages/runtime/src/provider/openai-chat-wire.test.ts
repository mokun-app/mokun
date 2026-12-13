import { describe, expect, it } from "vitest";

import {
  isOpenAiGptReasoningGeneration,
  isOpenAiModelFamily,
  isOpenAiReasoningChatModel,
  resolveOpenAiChatWireKind,
  unwrapRoutedModelId
} from "../models/model-identity.js";
import {
  applyOpenAiChatWire,
  isMissingOpenAiResponsesEndpoint,
  mapOpenAiResponsesReasoningEffort,
  modelRequiresMaxCompletionTokens,
  openAiChatToolsRequireReasoningNone,
  resolveOpenAiChatReasoningEffort,
  resolveOpenAiResponsesHostShape,
  shouldUseOpenAiResponses
} from "./openai-chat-wire.js";

describe("resolveOpenAiChatWireKind", () => {
  it("classifies GPT-5 / o-series and gpt-5-chat distinctly", () => {
    expect(resolveOpenAiChatWireKind("gpt-5.6-luna")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("openai/gpt-5.6-luna")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("gpt-5.6-sol")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("gpt-5.6-terra")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("gpt-5")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("o3")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("o3-mini")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("o4-mini")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("o1-preview")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("gpt-5-chat-latest")).toBe("chat_tuned");
    expect(resolveOpenAiChatWireKind("gpt-4.1")).toBe("standard");
    expect(resolveOpenAiChatWireKind("gpt-4o")).toBe("standard");
    expect(resolveOpenAiChatWireKind("qwen3.6-35b-a3b")).toBe("standard");
    expect(resolveOpenAiChatWireKind("databricks-gpt-5-6-luna")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("databricks-gpt-5-6-sol")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("databricks-gpt-5")).toBe("reasoning");
    expect(resolveOpenAiChatWireKind("databricks/databricks-gpt-5-6-luna@eu")).toBe("reasoning");
  });
});

describe("OpenAI generation classification", () => {
  it("classifies a generation by its number, not a table row", () => {
    for (const id of [
      "gpt-6-luna",
      "gpt-6",
      "gpt-7.2-terra",
      "gpt-10",
      "gpt-5.6",
      "azure/gpt-6-luna",
      "openai/gpt-6-luna",
      "openrouter/gpt-7",
      "databricks-gpt-6-luna",
      "databricks-gpt-6-0-sol",
      "o1",
      "o5-mini",
      "o12-pro"
    ]) {
      expect(resolveOpenAiChatWireKind(id), id).toBe("reasoning");
      expect(modelRequiresMaxCompletionTokens(id), id).toBe(true);
    }
    for (const id of ["gpt-6-chat", "gpt-6-chat-latest", "gpt-5-chat", "openai/gpt-7-chat"]) {
      expect(resolveOpenAiChatWireKind(id), id).toBe("chat_tuned");
      expect(modelRequiresMaxCompletionTokens(id), id).toBe(true);
    }
  });

  it("leaves earlier generations and lookalikes on the standard wire", () => {
    for (const id of [
      "gpt-4o",
      "gpt-4o-mini",
      "gpt-4.1",
      "gpt-4-turbo",
      "gpt-3.5-turbo",
      "gpt-35-turbo",
      "azure/gpt-35-turbo-16k",
      "gpt-oss-120b",
      "openai/gpt-oss-20b",
      "omni-moderation-latest",
      "o0",
      "o1x",
      "gpt-5x",
      "qwen3.6-35b-a3b",
      ""
    ]) {
      expect(resolveOpenAiChatWireKind(id), id).toBe("standard");
      expect(modelRequiresMaxCompletionTokens(id), id).toBe(false);
    }
  });

  it("asks for effort none with tools on gpt-<N> reasoning, not on o-series or chat-tuned", () => {
    expect(openAiChatToolsRequireReasoningNone("gpt-6-luna")).toBe(true);
    expect(openAiChatToolsRequireReasoningNone("databricks-gpt-5-6-luna")).toBe(true);
    expect(openAiChatToolsRequireReasoningNone("gpt-6-chat")).toBe(false);
    expect(openAiChatToolsRequireReasoningNone("o5-mini")).toBe(false);
    expect(openAiChatToolsRequireReasoningNone("gpt-4.1")).toBe(false);
    expect(isOpenAiGptReasoningGeneration("gpt-6-chat")).toBe(true);
    expect(isOpenAiGptReasoningGeneration("o3")).toBe(false);
  });

  it("recognises the OpenAI family across generations", () => {
    for (const id of [
      "gpt-4o",
      "gpt-3.5-turbo",
      "gpt-35-turbo",
      "gpt-6-luna",
      "o3",
      "openai/gpt-5.6-luna"
    ]) {
      expect(isOpenAiModelFamily(id), id).toBe(true);
    }
    for (const id of ["gpt-oss-120b", "omni-moderation-latest", "qwen3.6-35b-a3b"]) {
      expect(isOpenAiModelFamily(id), id).toBe(false);
    }
  });

  it("ends the gpt-6 payload on max_completion_tokens with no max_tokens", () => {
    const body: Record<string, unknown> = { model: "gpt-6-luna", max_tokens: 2048, stream: true };
    applyOpenAiChatWire(body, "gpt-6-luna");
    expect(body.max_completion_tokens).toBe(2048);
    expect("max_tokens" in body).toBe(false);
  });
});

describe("unwrapRoutedModelId", () => {
  it("strips slash authors and Databricks serving-host prefixes", () => {
    expect(unwrapRoutedModelId("openai/gpt-5.6-luna")).toBe("gpt-5.6-luna");
    expect(unwrapRoutedModelId("databricks-gpt-5-6-luna")).toBe("gpt-5-6-luna");
    expect(unwrapRoutedModelId("databricks-gpt-5.6-terra")).toBe("gpt-5.6-terra");
    expect(unwrapRoutedModelId("databricks/databricks-gpt-5-6-luna@eu")).toBe("gpt-5-6-luna@eu");
    expect(unwrapRoutedModelId("gpt-5.6-luna")).toBe("gpt-5.6-luna");
  });
});

describe("applyOpenAiChatWire", () => {
  it("remaps max_tokens and strips sampling for reasoning models", () => {
    const body: Record<string, unknown> = {
      model: "gpt-5.6-luna",
      max_tokens: 4096,
      temperature: 0.7,
      top_p: 0.9,
      presence_penalty: 1.5,
      frequency_penalty: 0.2,
      stop: ["\n"],
      n: 2,
      stream: true
    };
    applyOpenAiChatWire(body, "gpt-5.6-luna");
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBe(4096);
    expect(body.temperature).toBeUndefined();
    expect(body.top_p).toBeUndefined();
    expect(body.presence_penalty).toBeUndefined();
    expect(body.frequency_penalty).toBeUndefined();
    expect(body.stop).toBeUndefined();
    expect(body.n).toBeUndefined();
    expect(body.stream).toBe(true);
    expect(isOpenAiReasoningChatModel("gpt-5.6-luna")).toBe(true);
    expect(isOpenAiReasoningChatModel("openai/gpt-5.6-luna")).toBe(true);
  });

  it("remaps max_tokens for gpt-5-chat but keeps sampling", () => {
    const body: Record<string, unknown> = {
      max_tokens: 1024,
      temperature: 0.4
    };
    applyOpenAiChatWire(body, "gpt-5-chat-latest");
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBe(1024);
    expect(body.temperature).toBe(0.4);
    expect(modelRequiresMaxCompletionTokens("gpt-5-chat-latest")).toBe(true);
    expect(isOpenAiReasoningChatModel("gpt-5-chat-latest")).toBe(false);
  });

  it("leaves standard chat models untouched", () => {
    const body: Record<string, unknown> = {
      model: "gpt-4.1",
      max_tokens: 1024,
      temperature: 0.5
    };
    applyOpenAiChatWire(body, "gpt-4.1");
    expect(body.max_tokens).toBe(1024);
    expect(body.temperature).toBe(0.5);
  });
});

describe("resolveOpenAiChatReasoningEffort", () => {
  it("forces none when GPT-5 Chat Completions includes function tools", () => {
    expect(
      resolveOpenAiChatReasoningEffort({
        modelId: "gpt-5.6-luna",
        payload: { tools: [{ type: "function", function: { name: "x" } }] },
        requested: "low"
      })
    ).toBe("none");
    // Omitting requested still forces none — OpenAI defaults effort server-side.
    expect(
      resolveOpenAiChatReasoningEffort({
        modelId: "gpt-5.6-luna",
        payload: { tools: [{ type: "function", function: { name: "x" } }] }
      })
    ).toBe("none");
  });

  it("keeps requested effort when tools are absent", () => {
    expect(
      resolveOpenAiChatReasoningEffort({
        modelId: "gpt-5.6-luna",
        payload: {},
        requested: "low"
      })
    ).toBe("low");
  });
});

describe("shouldUseOpenAiResponses", () => {
  it("routes GPT-5.6 thinking-on on every OpenAI-compat host that can serve the family", () => {
    expect(
      shouldUseOpenAiResponses({
        provider: "openai",
        modelId: "gpt-5.6-luna",
        enableThinking: true,
        reasoningEffort: "medium"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "openrouter",
        modelId: "openai/gpt-5.6-sol",
        reasoningEffort: "low"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "azure",
        baseUrl: "https://my-res.openai.azure.com/openai/v1",
        modelId: "gpt-5.6-luna",
        enableThinking: true,
        reasoningEffort: "high"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "custom",
        baseUrl: "https://api.openai.com/v1",
        modelId: "gpt-5.6-terra",
        enableThinking: true
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "custom",
        baseUrl: "https://litellm.example/v1",
        modelId: "openai/gpt-5.6-luna",
        enableThinking: true,
        reasoningEffort: "medium"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "together",
        baseUrl: "https://api.together.ai/v1",
        modelId: "gpt-5.6-sol",
        reasoningEffort: "low"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "custom",
        baseUrl: "https://adb-123.azuredatabricks.net/serving-endpoints",
        modelId: "databricks-gpt-5-6-luna",
        enableThinking: true,
        reasoningEffort: "high"
      })
    ).toBe(true);
    expect(
      shouldUseOpenAiResponses({
        provider: "custom",
        baseUrl: "https://my-workspace.cloud.databricks.com/serving-endpoints",
        modelId: "databricks-gpt-5-6-sol",
        enableThinking: true,
        reasoningEffort: "medium"
      })
    ).toBe(true);
  });

  it("keeps thinking-off and native non-OpenAI hosts on Chat Completions", () => {
    expect(
      shouldUseOpenAiResponses({
        provider: "openai",
        modelId: "gpt-5.6-luna",
        enableThinking: false,
        reasoningEffort: "none"
      })
    ).toBe(false);
    expect(
      shouldUseOpenAiResponses({
        provider: "openai",
        modelId: "gpt-5-chat-latest",
        enableThinking: true,
        reasoningEffort: "medium"
      })
    ).toBe(false);
    expect(
      shouldUseOpenAiResponses({
        provider: "gemini",
        modelId: "gpt-5.6-luna",
        enableThinking: true,
        reasoningEffort: "high"
      })
    ).toBe(false);
    expect(
      shouldUseOpenAiResponses({
        provider: "groq",
        baseUrl: "https://api.groq.com/openai/v1",
        modelId: "gpt-5.6-luna",
        enableThinking: true,
        reasoningEffort: "medium"
      })
    ).toBe(false);
    expect(
      shouldUseOpenAiResponses({
        provider: "openai",
        modelId: "gpt-5.6-luna"
      })
    ).toBe(false);
  });
});

describe("isMissingOpenAiResponsesEndpoint", () => {
  it("treats 404/405/501 as a missing Responses surface", () => {
    expect(isMissingOpenAiResponsesEndpoint({ status: 404 })).toBe(true);
    expect(isMissingOpenAiResponsesEndpoint({ status: 405 })).toBe(true);
    expect(isMissingOpenAiResponsesEndpoint({ status: 501 })).toBe(true);
    expect(isMissingOpenAiResponsesEndpoint({ status: 400 })).toBe(false);
  });
});

describe("resolveOpenAiResponsesHostShape", () => {
  it("omits store and summary on Databricks and clamps effort to low|medium|high", () => {
    expect(
      resolveOpenAiResponsesHostShape({
        provider: "custom",
        baseUrl: "https://adb-123.azuredatabricks.net/serving-endpoints"
      })
    ).toEqual({
      omitStore: true,
      includeReasoningSummary: false,
      reasoningEffortVocab: "low_medium_high"
    });
    expect(
      resolveOpenAiResponsesHostShape({
        provider: "custom",
        baseUrl: "https://api.edenai.run/v3",
        modelId: "databricks/databricks-gpt-5-6-luna@eu"
      })
    ).toEqual({
      omitStore: true,
      includeReasoningSummary: false,
      reasoningEffortVocab: "low_medium_high"
    });
    expect(mapOpenAiResponsesReasoningEffort("xhigh", "low_medium_high")).toBe("high");
    expect(mapOpenAiResponsesReasoningEffort("max", "low_medium_high")).toBe("high");
    expect(mapOpenAiResponsesReasoningEffort("low", "low_medium_high")).toBe("low");
    expect(mapOpenAiResponsesReasoningEffort("none", "low_medium_high")).toBeUndefined();
  });

  it("keeps first-party OpenAI store:false and summary auto", () => {
    expect(
      resolveOpenAiResponsesHostShape({
        provider: "openai",
        baseUrl: "https://api.openai.com/v1"
      })
    ).toEqual({
      omitStore: false,
      includeReasoningSummary: true,
      reasoningEffortVocab: "openai"
    });
  });
});
