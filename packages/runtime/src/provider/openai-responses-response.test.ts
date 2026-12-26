import { describe, expect, it } from "vitest";

import {
  createOpenAiResponsesStreamState,
  mapOpenAiResponsesSseEvent,
  parseOpenAiResponsesResponse
} from "./openai-responses-response.js";

describe("OpenAI Responses response side", () => {
  it("round-trips output text, reasoning summaries, and function calls", () => {
    const response = parseOpenAiResponsesResponse(
      {
        id: "resp_1",
        output: [
          {
            type: "reasoning",
            summary: [{ type: "summary_text", text: "Need to look this up." }]
          },
          { type: "message", content: [{ type: "output_text", text: "hello" }] },
          { type: "function_call", call_id: "call_9", name: "lookup", arguments: "{}" }
        ]
      },
      "gpt-5.6-luna"
    );
    expect(response.choices[0]?.message.content).toBe("hello");
    expect(response.choices[0]?.message.reasoning_content).toBe("Need to look this up.");
    expect(response.choices[0]?.message.tool_calls?.[0]?.id).toBe("call_9");
    expect(response.choices[0]?.finish_reason).toBe("tool_calls");
  });

  it("maps reasoning summary stream deltas onto reasoning_content", () => {
    const state = createOpenAiResponsesStreamState();
    const chunk = mapOpenAiResponsesSseEvent(
      "response.reasoning_summary_text.delta",
      { delta: "Checking the repo." },
      state
    );
    expect(chunk?.choices[0]?.delta?.reasoning_content).toBe("Checking the repo.");
  });

  it("maps plaintext reasoning stream deltas onto reasoning_content", () => {
    const state = createOpenAiResponsesStreamState();
    const chunk = mapOpenAiResponsesSseEvent(
      "response.reasoning_text.delta",
      { delta: "I will inspect the tree." },
      state
    );
    expect(chunk?.choices[0]?.delta?.reasoning_content).toBe("I will inspect the tree.");
  });

  it("fills function-call arguments from output_item.done when deltas are absent", () => {
    const state = createOpenAiResponsesStreamState();
    const added = mapOpenAiResponsesSseEvent(
      "response.output_item.added",
      {
        item: {
          type: "function_call",
          call_id: "call_1",
          name: "update_todo_list",
          arguments: ""
        }
      },
      state
    );
    expect(added?.choices[0]?.delta?.tool_calls?.[0]?.function?.name).toBe("update_todo_list");
    expect(added?.choices[0]?.delta?.tool_calls?.[0]?.function?.arguments).toBe("");

    const done = mapOpenAiResponsesSseEvent(
      "response.output_item.done",
      {
        item: {
          type: "function_call",
          call_id: "call_1",
          name: "update_todo_list",
          arguments: '{"todos":[{"content":"inspect UI","status":"in_progress"}]}'
        }
      },
      state
    );
    expect(done?.choices[0]?.delta?.tool_calls?.[0]?.function?.arguments).toContain("inspect UI");
  });

  it("does not duplicate arguments when deltas already streamed", () => {
    const state = createOpenAiResponsesStreamState();
    mapOpenAiResponsesSseEvent(
      "response.output_item.added",
      { item: { type: "function_call", call_id: "call_2", name: "lookup", arguments: "" } },
      state
    );
    mapOpenAiResponsesSseEvent(
      "response.function_call_arguments.delta",
      { call_id: "call_2", delta: '{"id":1}' },
      state
    );
    expect(
      mapOpenAiResponsesSseEvent(
        "response.output_item.done",
        {
          item: {
            type: "function_call",
            call_id: "call_2",
            name: "lookup",
            arguments: '{"id":1}'
          }
        },
        state
      )
    ).toBeUndefined();
    expect(
      mapOpenAiResponsesSseEvent(
        "response.function_call_arguments.done",
        { call_id: "call_2", arguments: '{"id":1}' },
        state
      )
    ).toBeUndefined();
  });
});
