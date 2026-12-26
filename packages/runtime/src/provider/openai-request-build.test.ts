import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchReasoningCapabilities } from "../models/lmstudio-reasoning-capabilities.js";
import { resetModelIdentityRefs, setDeclaredModelRefs } from "../models/model-identity.js";
import { resetServingModelDescriptors } from "../models/serving-model-registry.js";

import { renderProviderRequest, renderProviderBudgetRequest } from "./openai-request-build.js";
import {
  collectToolPairingIssues,
  hasToolPairingViolation,
  validateProviderRequest
} from "./openai-request-validate.js";
import { resetWireSupportEvidence } from "./wire-support-evidence.js";
import { recordArgumentOrderEvidence } from "./tool-grammar-evidence.js";

afterEach(() => {
  resetModelIdentityRefs();
  resetWireSupportEvidence();
  resetServingModelDescriptors();
  vi.restoreAllMocks();
});

describe("provider request contract", () => {
  it("returns the exact serialized provider body and its component breakdown", () => {
    const rendered = renderProviderRequest(
      {
        model: "local-model",
        messages: [
          { role: "system", content: "instructions" },
          { role: "user", content: "hello" }
        ],
        max_tokens: 128
      },
      true,
      { baseUrl: "http://127.0.0.1:1234/v1" }
    );

    expect(JSON.parse(rendered.serialized)).toEqual(rendered.body);
    expect(rendered.components.serializedBytes).toBeGreaterThan(0);
    expect(rendered.components.messageCount).toBe(2);
    expect(rendered.components.roleSummary).toEqual({ system: 1, user: 1 });
    expect(rendered.components.systemBytes).toBeGreaterThan(0);
    expect(rendered.components.historyTextBytes).toBeGreaterThan(0);
  });

  it("forwards parallel_tool_calls to a loopback llama.cpp endpoint", () => {
    const rendered = renderProviderRequest(
      {
        model: "local-model",
        messages: [{ role: "user", content: "hello" }],
        tools: [{ type: "function", function: { name: "read", parameters: { type: "object" } } }],
        tool_choice: "auto",
        parallel_tool_calls: true
      },
      true,
      { baseUrl: "http://127.0.0.1:8080/v1" }
    );
    expect((rendered.body as Record<string, unknown>).parallel_tool_calls).toBe(true);
  });

  it("keeps prompt_cache_key only for first-party OpenAI", () => {
    const request = {
      model: "gpt-4.1",
      messages: [{ role: "user" as const, content: "hello" }],
      prompt_cache_key: "mokun-session"
    };
    const local = renderProviderRequest({ ...request, model: "local-model" }, true, {
      baseUrl: "http://127.0.0.1:8080/v1"
    });
    expect((local.body as Record<string, unknown>).prompt_cache_key).toBeUndefined();
    const groq = renderProviderRequest(request, true, {
      baseUrl: "https://api.groq.com/openai/v1",
      provider: "groq"
    });
    expect((groq.body as Record<string, unknown>).prompt_cache_key).toBeUndefined();
    const openai = renderProviderRequest(request, true, {
      baseUrl: "https://api.openai.com/v1",
      provider: "openai"
    });
    expect((openai.body as Record<string, unknown>).prompt_cache_key).toBe("mokun-session");
  });

  it("rejects a late system message for a leading-only template", () => {
    const issues = validateProviderRequest(
      {
        model: "strict-local-model",
        messages: [
          { role: "system", content: "stable instructions" },
          { role: "user", content: "hello" },
          { role: "system", content: "resume marker" }
        ]
      },
      {
        provider: "local-serving-stack",
        model: "strict-local-model",
        systemPlacement: "leading_only"
      }
    );

    expect(issues).toContainEqual(
      expect.objectContaining({
        kind: "invalid_message_layout",
        code: "late_system_message",
        index: 2,
        remedy: "render the control through the provider's legal control channel"
      })
    );
  });

  it("requires matching tool results and rejects orphan results", () => {
    const missing = validateProviderRequest({
      model: "model",
      messages: [
        {
          role: "assistant",
          content: null,
          tool_calls: [
            { id: "call-1", type: "function", function: { name: "read", arguments: "{}" } }
          ]
        },
        { role: "user", content: "continue" }
      ]
    });
    expect(missing).toContainEqual(
      expect.objectContaining({ code: "missing_tool_result", index: 0 })
    );

    const orphanMessages = [{ role: "tool" as const, tool_call_id: "unknown", content: "result" }];
    const orphan = validateProviderRequest({
      model: "model",
      messages: orphanMessages
    });
    expect(orphan).toContainEqual(
      expect.objectContaining({ code: "orphan_tool_result", index: 0 })
    );
    expect(collectToolPairingIssues(orphanMessages)).toEqual([
      expect.objectContaining({ code: "orphan_tool_result", index: 0 })
    ]);
    expect(hasToolPairingViolation(orphanMessages)).toBe(true);
  });

  it("validates Anthropic's converted top-level system shape", () => {
    const issues = validateProviderRequest(
      {
        model: "claude",
        system: [{ type: "text", text: "instructions" }],
        messages: [{ role: "system", content: "not legal here" }]
      },
      { wire: "anthropic_messages", provider: "anthropic", model: "claude" }
    );

    expect(issues).toContainEqual(
      expect.objectContaining({
        code: "invalid_message",
        index: 0,
        remedy: "move instructions to the top-level system field"
      })
    );
  });

  it("accounts for encoded image bytes in transport without changing the message contract", () => {
    const rendered = renderProviderRequest(
      {
        model: "vision-model",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "inspect" },
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${"A".repeat(20)}` } }
            ]
          }
        ]
      },
      true,
      { baseUrl: "https://provider.example/v1" }
    );

    expect(rendered.components.transportBodyBytes).toBe(rendered.components.serializedBytes);
    expect(rendered.components.imageEncodedBytes).toBeGreaterThan(20);
    expect(rendered.components.historyTextBytes).toBeLessThan(100);
    expect(rendered.components.largestRemovableComponent).toBe("provider_extensions");
  });

  it("uses the same renderer for exact transport-budget bodies", () => {
    const rendered = renderProviderBudgetRequest({
      model: "vision-model",
      messages: [{ role: "user", content: "hello" }],
      enableThinking: false,
      maxTokens: 128,
      target: { baseUrl: "https://provider.example/v1" }
    });
    expect(JSON.parse(rendered.serialized)).toEqual(rendered.body);
    expect(rendered.components.transportBodyBytes).toBe(rendered.components.serializedBytes);
  });

  it("rejects the GPT-5 reasoning-plus-tools combination on the final body", () => {
    const issues = validateProviderRequest(
      {
        model: "gpt-5.6-luna",
        messages: [{ role: "user", content: "use the tool" }],
        tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }],
        reasoning_effort: "low"
      },
      {
        provider: "azure",
        model: "gpt-5.6-luna",
        reasoningEffortWithTools: "none_only"
      }
    );

    expect(issues).toContainEqual(
      expect.objectContaining({ code: "unsupported_field", field: "reasoning_effort" })
    );
  });

  it("applies GPT-5 tool normalization to routed OpenAI model ids", () => {
    const rendered = renderProviderRequest(
      {
        model: "openai/gpt-5.6-luna",
        messages: [{ role: "user", content: "use the tool" }],
        max_tokens: 256,
        reasoning_effort: "low",
        tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }]
      },
      true,
      { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }
    );

    const body = rendered.body as Record<string, unknown>;
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBe(256);
    expect(body.reasoning_effort).toBe("none");
  });

  it("applies GPT-5 tool normalization to an Azure deployment declared as a GPT-5 model", () => {
    const azure = { provider: "azure", baseUrl: "https://res.openai.azure.com/openai/v1" };
    const request = {
      model: "my-coder",
      messages: [{ role: "user" as const, content: "use the tool" }],
      max_tokens: 256,
      reasoning_effort: "low" as const,
      tools: [
        { type: "function" as const, function: { name: "lookup", parameters: { type: "object" } } }
      ]
    };
    const undeclared = renderProviderRequest(request, true, azure).body as Record<string, unknown>;
    expect(undeclared.max_completion_tokens).toBeUndefined();

    setDeclaredModelRefs("azure", { "my-coder": "gpt-5.6-luna" });
    const body = renderProviderRequest(request, true, azure).body as Record<string, unknown>;
    expect(body.model).toBe("my-coder");
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBe(256);
    expect(body.reasoning_effort).toBe("none");
  });

  it("forces none reasoning for routed GPT-5 tools on custom EdenAI-compatible hosts", () => {
    const rendered = renderProviderRequest(
      {
        model: "openai/gpt-5.6-luna",
        messages: [{ role: "user", content: "review the app" }],
        max_tokens: 32768,
        tools: [
          { type: "function", function: { name: "workspace_read", parameters: { type: "object" } } }
        ]
      },
      true,
      { provider: "custom", baseUrl: "https://api.edenai.run/v3" }
    );

    const body = rendered.body as Record<string, unknown>;
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBe(32768);
    expect(body.reasoning_effort).toBe("none");
  });

  it("folds late system rows when target systemPlacement is leading_only", () => {
    const rendered = renderProviderRequest(
      {
        model: "unknown-local",
        messages: [
          { role: "system", content: "stable" },
          { role: "user", content: "hi" },
          { role: "system", content: "late control" }
        ]
      },
      false,
      { baseUrl: "http://127.0.0.1:1234/v1", systemPlacement: "leading_only" }
    );

    expect(rendered.body.messages?.map((m) => m.role)).toEqual(["system", "user"]);
    expect(String(rendered.body.messages?.[1]?.content ?? "")).toContain("late control");
  });

  it("strips grammar-unsafe maxItems for Tailscale custom llama.cpp without strict:true", () => {
    const rendered = renderProviderRequest(
      {
        model: "Qwen3.6-35B-A3B",
        messages: [{ role: "user", content: "write a paper" }],
        tools: [
          {
            type: "function",
            function: {
              name: "create_document",
              parameters: {
                type: "object",
                properties: {
                  blocks: {
                    type: "array",
                    maxItems: 500,
                    items: {
                      type: "object",
                      properties: {
                        table: {
                          type: "object",
                          properties: {
                            rows: { type: "array", maxItems: 10_000 }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        ]
      },
      true,
      {
        provider: "custom",
        baseUrl: "https://mac-mini.tailnet-0000.ts.net/v1"
      }
    );

    const tools = rendered.body.tools as Array<{
      function: { strict?: boolean; parameters: Record<string, any> };
    }>;
    const params = tools[0]!.function.parameters;
    expect(tools[0]!.function.strict).toBeUndefined();
    expect(params.additionalProperties).toBeUndefined();
    expect(params.properties.blocks.maxItems).toBe(500);
    expect(
      params.properties.blocks.items.properties.table.properties.rows.maxItems
    ).toBeUndefined();
  });

  it("stops marking tools strict for an identity that lost arguments, with the schema unchanged", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const baseUrl = "http://127.0.0.1:1235/v1";
    const wireTool = () => {
      const rendered = renderProviderRequest(
        {
          model: "local-model",
          messages: [{ role: "user", content: "read it" }],
          tools: [
            {
              type: "function",
              function: {
                name: "read",
                parameters: { type: "object", properties: { path: { type: "string" } } }
              }
            }
          ]
        },
        true,
        { provider: "custom", baseUrl }
      );
      return (rendered.body.tools as Array<{ function: Record<string, unknown> }>)[0]!.function;
    };

    const strict = wireTool();
    expect(strict.strict).toBe(true);

    recordArgumentOrderEvidence("local-model", { provider: "custom", endpointUrl: baseUrl }, true);
    const unforced = wireTool();
    expect(unforced.strict).toBeUndefined();
    // Templates render the schema, not the flag: the prompt prefix stays.
    expect(unforced.parameters).toEqual(strict.parameters);
  });

  it("sends a loopback model the reasoning level its server declares, and only those", async () => {
    const baseUrl = "http://127.0.0.1:1235/v1";
    const model = "local/Inkling-2-Mini-Q4_K_M";
    const sent = (effort: "low" | "high" | "max" | "medium") => {
      const rendered = renderProviderRequest(
        { model, messages: [{ role: "user", content: "hi" }], reasoning_effort: effort },
        true,
        { provider: "custom", baseUrl }
      );
      return (rendered.body as Record<string, unknown>).reasoning_effort;
    };

    // The family row alone keeps the field off the local wire.
    expect(sent("low")).toBeUndefined();

    await fetchReasoningCapabilities(baseUrl, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: model,
                reasoning_efforts: ["none", "low", "high"],
                reasoning_effort_aliases: { max: "high" }
              }
            ]
          })
        )
    });

    expect(sent("low")).toBe("low");
    expect(sent("high")).toBe("high");
    expect(sent("max")).toBe("max");
    expect(sent("medium")).toBeUndefined();
  });

  it("turns thinking off with the off level the server declares when the request names no level", async () => {
    const baseUrl = "http://127.0.0.1:1235/v1";
    const model = "local/Sample-Reasoner-30B-Q4_K_M";
    const sent = (request: { enable_thinking: boolean; reasoning_effort?: "low" }) =>
      (
        renderProviderRequest(
          { model, messages: [{ role: "user", content: "sort these notes" }], ...request },
          true,
          { provider: "custom", baseUrl }
        ).body as Record<string, unknown>
      ).reasoning_effort;

    // A server that declares nothing gets no level it may not know.
    expect(sent({ enable_thinking: false })).toBeUndefined();

    await fetchReasoningCapabilities(baseUrl, {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: model,
                reasoning_efforts: ["none", "low", "high"],
                default_reasoning_effort: "high"
              }
            ]
          })
        )
    });

    // Without a level the server would think at its default.
    expect(sent({ enable_thinking: false })).toBe("none");
    expect(sent({ enable_thinking: true })).toBeUndefined();
    expect(sent({ enable_thinking: true, reasoning_effort: "low" })).toBe("low");
  });
});
