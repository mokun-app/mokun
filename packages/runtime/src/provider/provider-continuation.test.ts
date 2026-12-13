import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk, ProviderMessage } from "./openai-provider-types.js";
import {
  ChatContinuationCollector,
  captureChatContinuation,
  continuationOrigin,
  mergeContinuations,
  renderChatContinuation,
  replayableContinuationItems,
  type ProviderContinuation
} from "./provider-continuation.js";

const GEMINI = continuationOrigin(
  "https://generativelanguage.googleapis.com/v1beta/openai",
  "gemini-3-pro"
);

async function collect(chunks: ChatCompletionChunk[], origin: string) {
  async function* source() {
    yield* chunks;
  }
  const out: ChatCompletionChunk[] = [];
  for await (const chunk of captureChatContinuation(source(), origin)) out.push(chunk);
  return out;
}

describe("provider continuation", () => {
  it("binds origin to the credential-free endpoint and exact model", () => {
    expect(continuationOrigin("https://api.example.com/v1?key=secret", "m-1")).toBe(
      "https://api.example.com/v1|m-1"
    );
    expect(continuationOrigin("https://api.example.com/v1", "m-1")).not.toBe(
      continuationOrigin("https://api.example.com/v1", "m-2")
    );
  });

  it("concatenates same-wire items in order and keeps other wires separate", () => {
    const a: ProviderContinuation = { wire: "openai-responses", origin: "o", items: [{ id: 1 }] };
    const b: ProviderContinuation = { wire: "openai-responses", origin: "o", items: [{ id: 2 }] };
    const c: ProviderContinuation = { wire: "chat-reasoning-details", origin: "o", items: [{}] };
    const merged = mergeContinuations([a], [b, c]);
    expect(merged).toEqual([
      { wire: "openai-responses", origin: "o", items: [{ id: 1 }, { id: 2 }] },
      c
    ]);
    // Inputs are never mutated — history messages stay byte-stable.
    expect(a.items).toEqual([{ id: 1 }]);
  });

  it("replays only to the identical origin", () => {
    const message: ProviderMessage = {
      role: "assistant",
      continuation: [{ wire: "openai-responses", origin: "o-1", items: [{ id: "rs_1" }] }]
    };
    expect(replayableContinuationItems(message, "openai-responses", "o-1")).toEqual([
      { id: "rs_1" }
    ]);
    expect(replayableContinuationItems(message, "openai-responses", "o-2")).toBeUndefined();
    expect(replayableContinuationItems(message, "anthropic-messages", "o-1")).toBeUndefined();
  });

  it("merges streamed reasoning_details by index and keeps the signature", () => {
    const collector = new ChatContinuationCollector();
    collector.observe({
      reasoning_details: [
        { type: "reasoning.text", text: "Let me ", index: 0, format: "anthropic-claude-v1" }
      ]
    });
    collector.observe({
      reasoning_details: [{ type: "reasoning.text", text: "check.", index: 0 }]
    });
    collector.observe({
      reasoning_details: [{ type: "reasoning.text", signature: "sig", index: 0 }]
    });
    expect(collector.finish()).toEqual([
      {
        wire: "chat-reasoning-details",
        origin: "",
        items: [
          {
            type: "reasoning.text",
            text: "Let me check.",
            index: 0,
            format: "anthropic-claude-v1",
            signature: "sig"
          }
        ]
      }
    ]);
  });

  it("round-trips a Gemini thought signature on the first parallel call only", async () => {
    const signature = { google: { thought_signature: "SIG_A" } };
    const out = await collect(
      [
        {
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call_paris",
                    function: { name: "weather", arguments: '{"city":"Paris"}' },
                    extra_content: signature
                  },
                  {
                    index: 1,
                    id: "call_london",
                    function: { name: "weather", arguments: '{"city":"London"}' }
                  }
                ]
              }
            }
          ]
        },
        { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }
      ],
      GEMINI
    );
    const continuation = out.at(-1)?.choices[0]?.delta?.continuation;
    expect(continuation).toEqual([
      {
        wire: "chat-tool-call-extra",
        origin: GEMINI,
        items: [{ tool_call_id: "call_paris", extra_content: signature }]
      }
    ]);

    const history: ProviderMessage = {
      role: "assistant",
      tool_calls: [
        {
          id: "call_paris",
          type: "function",
          function: { name: "weather", arguments: '{"city":"Paris"}' }
        },
        {
          id: "call_london",
          type: "function",
          function: { name: "weather", arguments: '{"city":"London"}' }
        }
      ],
      continuation: continuation!
    };
    const wire = renderChatContinuation(history, GEMINI) as Record<string, any>;
    expect(wire.continuation).toBeUndefined();
    expect(wire.tool_calls[0].extra_content).toEqual(signature);
    expect(wire.tool_calls[1].extra_content).toBeUndefined();

    // Another endpoint/model never sees the signature — and never the field.
    const foreign = renderChatContinuation(history, "http://127.0.0.1:8080/v1|qwen") as Record<
      string,
      any
    >;
    expect(foreign.continuation).toBeUndefined();
    expect(foreign.tool_calls[0].extra_content).toBeUndefined();
  });

  it("stamps origin on parser-emitted segments", async () => {
    const out = await collect(
      [
        {
          choices: [
            {
              index: 0,
              delta: {
                continuation: [{ wire: "openai-responses", origin: "", items: [{ id: "rs" }] }]
              }
            }
          ]
        }
      ],
      "origin-x"
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.choices[0]!.delta!.continuation![0]!.origin).toBe("origin-x");
  });

  it("emits nothing extra for a plain local stream", async () => {
    const out = await collect(
      [{ choices: [{ index: 0, delta: { content: "hi" }, finish_reason: "stop" }] }],
      "local"
    );
    expect(out).toHaveLength(1);
  });
});

describe("Gemini thought-signature fallback (wire policy)", () => {
  const call = (id: string) => ({
    id,
    type: "function" as const,
    function: { name: "weather", arguments: "{}" }
  });
  const base = "https://generativelanguage.googleapis.com/v1beta/openai";

  it("fills only current-turn steps that never received a signature", async () => {
    const { buildProviderPayload } = await import("./openai-request-build.js");
    const payload = buildProviderPayload(
      {
        model: "gemini-3-pro",
        messages: [
          { role: "user", content: "old question" },
          { role: "assistant", tool_calls: [call("old")] },
          { role: "tool", tool_call_id: "old", content: "x" },
          { role: "user", content: "new question" },
          { role: "assistant", tool_calls: [call("a"), call("b")] },
          { role: "tool", tool_call_id: "a", content: "1" },
          { role: "tool", tool_call_id: "b", content: "2" },
          {
            role: "assistant",
            tool_calls: [call("c")],
            continuation: [
              {
                wire: "chat-tool-call-extra",
                origin: continuationOrigin(base, "gemini-3-pro"),
                items: [
                  { tool_call_id: "c", extra_content: { google: { thought_signature: "REAL" } } }
                ]
              }
            ]
          },
          { role: "tool", tool_call_id: "c", content: "3" }
        ]
      },
      false,
      { provider: "gemini", baseUrl: base }
    );
    const messages = payload.messages as unknown as Array<Record<string, any>>;
    expect(messages[1]!.tool_calls[0].extra_content).toBeUndefined();
    expect(messages[4]!.tool_calls[0].extra_content).toEqual({
      google: { thought_signature: "skip_thought_signature_validator" }
    });
    expect(messages[4]!.tool_calls[1].extra_content).toBeUndefined();
    expect(messages[7]!.tool_calls[0].extra_content).toEqual({
      google: { thought_signature: "REAL" }
    });
  });

  it("never adds the Gemini skip value on other providers", async () => {
    const { buildProviderPayload } = await import("./openai-request-build.js");
    const payload = buildProviderPayload(
      {
        model: "gpt-5.6-luna",
        messages: [
          { role: "user", content: "q" },
          { role: "assistant", tool_calls: [call("a")] },
          { role: "tool", tool_call_id: "a", content: "1" }
        ]
      },
      false,
      { provider: "openai", baseUrl: "https://api.openai.com/v1" }
    );
    expect(JSON.stringify(payload.messages)).not.toContain("extra_content");
  });
});
