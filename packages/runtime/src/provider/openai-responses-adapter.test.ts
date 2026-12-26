import { describe, expect, it } from "vitest";

import {
  renderOpenAiResponsesRequest,
  tryRenderOpenAiResponsesTransport
} from "./openai-responses-adapter.js";
import {
  createOpenAiResponsesStreamState,
  mapOpenAiResponsesSseEvent,
  parseOpenAiResponsesResponse
} from "./openai-responses-response.js";

describe("OpenAI Responses adapter", () => {
  it("preserves function-call and function-output ids", () => {
    const rendered = renderOpenAiResponsesRequest({
      model: "gpt-5.6-luna",
      messages: [
        { role: "system", content: "Use tools." },
        { role: "user", content: "look up the item" },
        {
          role: "assistant",
          tool_calls: [
            {
              id: "call_123",
              type: "function",
              function: { name: "lookup", arguments: '{"id":1}' }
            }
          ]
        },
        { role: "tool", tool_call_id: "call_123", content: "found" }
      ],
      tools: [
        {
          type: "function",
          function: { name: "lookup", parameters: { type: "object" } }
        }
      ],
      max_tokens: 100
    });

    expect(rendered.body.instructions).toBe("Use tools.");
    expect(rendered.body.input).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "function_call", call_id: "call_123" }),
        expect.objectContaining({ type: "function_call_output", call_id: "call_123" })
      ])
    );
    expect(rendered.functionCallIds).toEqual(["call_123"]);
    expect(rendered.functionOutputIds).toEqual(["call_123"]);
    expect(rendered.body.max_output_tokens).toBe(100);
    expect(rendered.body.store).toBe(false);
    expect(rendered.body.reasoning).toEqual({ summary: "auto" });
  });

  it("carries the tool choice, parallel calls and image parts", () => {
    const tools = [
      { type: "function" as const, function: { name: "lookup", parameters: { type: "object" } } }
    ];
    const rendered = renderOpenAiResponsesRequest({
      model: "gpt-5.6-sol",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "what is on this chart?" },
            { type: "image_url", image_url: { url: "data:image/png;base64,AAAA", detail: "low" } }
          ]
        }
      ],
      tools,
      tool_choice: "none",
      parallel_tool_calls: false
    });
    expect(rendered.body.tool_choice).toBe("none");
    expect(rendered.body.parallel_tool_calls).toBe(false);
    expect(rendered.body.input).toEqual([
      {
        type: "message",
        role: "user",
        content: [
          { type: "input_text", text: "what is on this chart?" },
          { type: "input_image", image_url: "data:image/png;base64,AAAA", detail: "low" }
        ]
      }
    ]);
  });

  it("sends no tool choice without tools and keeps text-only turns a string", () => {
    const rendered = renderOpenAiResponsesRequest({
      model: "gpt-5.6-sol",
      messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
      tool_choice: "required"
    });
    expect(rendered.body.tool_choice).toBeUndefined();
    expect(rendered.body.input).toEqual([{ type: "message", role: "user", content: "hello" }]);
  });

  it("refuses a tool message that names no call", () => {
    expect(() =>
      renderOpenAiResponsesRequest({
        model: "gpt-5.6-sol",
        messages: [{ role: "tool", content: "orphan" }]
      })
    ).toThrow(/tool_call_id/);
  });

  it("opts into reasoning summaries when effort is set", () => {
    const rendered = renderOpenAiResponsesRequest({
      model: "gpt-5.6-sol",
      messages: [{ role: "user", content: "plan the change" }],
      reasoning_effort: "high",
      enable_thinking: true
    });
    expect(rendered.body.reasoning).toEqual({ effort: "high", summary: "auto" });
  });

  it("sends explicit none when thinking is off", () => {
    const rendered = renderOpenAiResponsesRequest({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hi" }],
      enable_thinking: false,
      reasoning_effort: "none"
    });
    expect(rendered.body.reasoning).toEqual({ effort: "none" });
  });

  it("selects Responses transport only when GPT-5 thinking is on", () => {
    expect(
      tryRenderOpenAiResponsesTransport(
        {
          model: "gpt-5.6-luna",
          messages: [{ role: "user", content: "hi" }],
          enable_thinking: true,
          reasoning_effort: "medium",
          tools: [
            { type: "function", function: { name: "lookup", parameters: { type: "object" } } }
          ]
        },
        { stream: true, provider: "openai", baseUrl: "https://api.openai.com/v1" }
      )
    ).not.toBeNull();
    expect(
      tryRenderOpenAiResponsesTransport(
        {
          model: "gpt-5.6-luna",
          messages: [{ role: "user", content: "hi" }],
          enable_thinking: true,
          reasoning_effort: "medium"
        },
        {
          stream: true,
          provider: "azure",
          baseUrl: "https://my-res.openai.azure.com/openai/v1"
        }
      )
    ).not.toBeNull();
    expect(
      tryRenderOpenAiResponsesTransport(
        {
          model: "gpt-5.6-luna",
          messages: [{ role: "user", content: "hi" }],
          enable_thinking: false,
          reasoning_effort: "none"
        },
        { stream: true, provider: "openai", baseUrl: "https://api.openai.com/v1" }
      )
    ).toBeNull();
  });

  it("omits store and reasoning.summary on Databricks GPT-5.6 thinking+tools", () => {
    const rendered = tryRenderOpenAiResponsesTransport(
      {
        model: "databricks-gpt-5-6-luna",
        messages: [{ role: "user", content: "look this up" }],
        enable_thinking: true,
        reasoning_effort: "xhigh",
        tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }]
      },
      {
        stream: true,
        provider: "custom",
        baseUrl: "https://adb-123.azuredatabricks.net/serving-endpoints"
      }
    );
    expect(rendered).not.toBeNull();
    const body = JSON.parse(rendered!.serialized) as Record<string, unknown>;
    expect(body.store).toBeUndefined();
    expect(body.reasoning).toEqual({ effort: "high" });
    expect(Array.isArray(body.tools)).toBe(true);
    expect(body.model).toBe("databricks-gpt-5-6-luna");
  });

  it("uses Databricks Responses shape for aggregator-routed databricks/* ids", () => {
    const rendered = tryRenderOpenAiResponsesTransport(
      {
        model: "databricks/databricks-gpt-5-6-luna@eu",
        messages: [{ role: "user", content: "look this up" }],
        enable_thinking: true,
        reasoning_effort: "high",
        tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }]
      },
      {
        stream: true,
        provider: "custom",
        baseUrl: "https://api.edenai.run/v3"
      }
    );
    expect(rendered).not.toBeNull();
    const body = JSON.parse(rendered!.serialized) as Record<string, unknown>;
    expect(body.store).toBeUndefined();
    expect(body.reasoning).toEqual({ effort: "high" });
    expect(body.model).toBe("databricks/databricks-gpt-5-6-luna@eu");
  });

  describe("stateless reasoning continuation", () => {
    // Shape from developers.openai.com/api/docs/guides/reasoning (Sep 2026).
    const REASONING_ITEM = {
      id: "rs_1",
      type: "reasoning",
      summary: [{ type: "summary_text", text: "Need to look this up." }],
      encrypted_content: "gAAAAAB-ciphertext"
    };
    const ORIGIN = "https://api.openai.com/v1|gpt-5.6-luna";

    it("records reasoning items with their ciphertext as continuation", () => {
      const response = parseOpenAiResponsesResponse(
        {
          output: [
            REASONING_ITEM,
            { type: "function_call", call_id: "call_1", name: "lookup", arguments: "{}" }
          ]
        },
        "gpt-5.6-luna"
      );
      expect(response.choices[0]?.message.continuation).toEqual([
        { wire: "openai-responses", origin: "", items: [REASONING_ITEM] }
      ]);
    });

    it("never records an id-only item (store:false cannot resolve it)", () => {
      const response = parseOpenAiResponsesResponse(
        { output: [{ id: "rs_2", type: "reasoning", summary: [] }] },
        "gpt-5.6-luna"
      );
      expect(response.choices[0]?.message.continuation).toBeUndefined();
      const state = createOpenAiResponsesStreamState();
      expect(
        mapOpenAiResponsesSseEvent(
          "response.output_item.done",
          { item: { id: "rs_2", type: "reasoning", summary: [] } },
          state
        )
      ).toBeUndefined();
    });

    it("captures the final encrypted item from output_item.done", () => {
      const chunk = mapOpenAiResponsesSseEvent(
        "response.output_item.done",
        { item: REASONING_ITEM },
        createOpenAiResponsesStreamState()
      );
      expect(chunk?.choices[0]?.delta?.continuation).toEqual([
        { wire: "openai-responses", origin: "", items: [REASONING_ITEM] }
      ]);
    });

    it("replays the original items before the calls — never a rebuilt summary", () => {
      const assistant = {
        role: "assistant" as const,
        reasoning_content: "Need to look this up.",
        tool_calls: [
          { id: "call_1", type: "function" as const, function: { name: "lookup", arguments: "{}" } }
        ],
        continuation: [
          { wire: "openai-responses" as const, origin: ORIGIN, items: [REASONING_ITEM] }
        ]
      };
      const messages = [
        { role: "user" as const, content: "look it up" },
        assistant,
        { role: "tool" as const, tool_call_id: "call_1", content: "found" }
      ];
      const same = renderOpenAiResponsesRequest(
        { model: "gpt-5.6-luna", messages, enable_thinking: true },
        { origin: ORIGIN }
      );
      expect(same.body.input.map((item) => item.type)).toEqual([
        "message",
        "reasoning",
        "function_call",
        "function_call_output"
      ]);
      expect(same.body.input[1]).toEqual(REASONING_ITEM);
      expect(same.body.include).toEqual(["reasoning.encrypted_content"]);

      const foreign = renderOpenAiResponsesRequest(
        { model: "gpt-5.6-sol", messages, enable_thinking: true },
        { origin: "https://api.openai.com/v1|gpt-5.6-sol" }
      );
      expect(foreign.body.input.some((item) => item.type === "reasoning")).toBe(false);
    });
  });
});
