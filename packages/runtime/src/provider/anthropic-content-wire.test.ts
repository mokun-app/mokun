import { describe, expect, it, vi } from "vitest";

import type { ProviderMessage } from "./openai-provider-types.js";
import {
  AnthropicStreamLayout,
  applyPromptCaching,
  fromAnthropicResponse,
  toAnthropicMessages,
  type AnthropicRequest
} from "./anthropic-content-wire.js";
import { continuationOrigin } from "./provider-continuation.js";

const ORIGIN = continuationOrigin("https://api.anthropic.com", "claude-fable-5-1");

// Shapes from platform.claude.com/docs/en/build-with-claude/thinking (Sep 2026).
const THINKING = {
  type: "thinking",
  thinking: "Check the weather first.",
  signature: "EqQBCgIYAh"
};
const REDACTED = { type: "redacted_thinking", data: "EmwKAhgBEgy3va3pzix" };

function toolTurnResponse() {
  return fromAnthropicResponse(
    {
      id: "msg_1",
      stop_reason: "tool_use",
      content: [
        THINKING,
        REDACTED,
        { type: "text", text: "Looking it up." },
        { type: "tool_use", id: "toolu_1", name: "weather", input: { city: "Paris" } }
      ]
    },
    "claude-fable-5-1"
  );
}

function assistantFromResponse(): ProviderMessage {
  const message = toolTurnResponse().choices[0]!.message;
  return {
    role: "assistant",
    // Mokun keeps pre-tool prose out of history on tool turns.
    tool_calls: message.tool_calls!,
    ...(message.reasoning_content ? { reasoning_content: message.reasoning_content } : {}),
    continuation: message.continuation!.map((segment) => ({ ...segment, origin: ORIGIN }))
  };
}

describe("anthropic content wire", () => {
  it("records the native layout: signed + redacted thinking, text, tool_use ref", () => {
    const message = toolTurnResponse().choices[0]!.message;
    expect(message.reasoning_content).toBe("Check the weather first.");
    expect(message.continuation).toEqual([
      {
        wire: "anthropic-messages",
        origin: "",
        items: [
          THINKING,
          REDACTED,
          { type: "text", text: "Looking it up." },
          { type: "tool_use", id: "toolu_1" }
        ]
      }
    ]);
  });

  it("replays the assistant turn exactly as received to the same origin", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "Be brief." },
      { role: "user", content: "Weather in Paris?" },
      assistantFromResponse(),
      { role: "tool", tool_call_id: "toolu_1", content: "Sunny" }
    ];
    const { system, messages } = toAnthropicMessages(history, {
      origin: ORIGIN,
      systemPlacement: "leading_or_interleaved"
    });
    expect(system).toBe("Be brief.");
    expect(messages[1]).toEqual({
      role: "assistant",
      content: [
        THINKING,
        REDACTED,
        { type: "text", text: "Looking it up." },
        { type: "tool_use", id: "toolu_1", name: "weather", input: { city: "Paris" } }
      ]
    });
    expect(messages[2]).toEqual({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "Sunny" }]
    });
  });

  it("never replays signed blocks to another model", () => {
    const { messages } = toAnthropicMessages(
      [
        { role: "user", content: "q" },
        assistantFromResponse(),
        { role: "tool", tool_call_id: "toolu_1", content: "Sunny" }
      ],
      { origin: continuationOrigin("https://api.anthropic.com", "claude-opus-5-5") }
    );
    expect(messages[1]!.content).toEqual([
      { type: "tool_use", id: "toolu_1", name: "weather", input: { city: "Paris" } }
    ]);
  });

  it("pairs replayed tool_use with the executed calls (dedupe / rewrite safe)", () => {
    const assistant = assistantFromResponse();
    assistant.tool_calls = [
      {
        id: "toolu_1",
        type: "function",
        function: { name: "weather", arguments: '{"city":"Rome"}' }
      },
      { id: "toolu_extra", type: "function", function: { name: "clock", arguments: "{}" } }
    ];
    const { messages } = toAnthropicMessages(
      [
        { role: "user", content: "q" },
        assistant,
        { role: "tool", tool_call_id: "toolu_1", content: "Sunny" },
        { role: "tool", tool_call_id: "toolu_extra", content: "12:00" }
      ],
      { origin: ORIGIN }
    );
    const content = messages[1]!.content as Array<Record<string, unknown>>;
    expect(content.map((block) => block.type)).toEqual([
      "thinking",
      "redacted_thinking",
      "text",
      "tool_use",
      "tool_use"
    ]);
    expect(content[3]).toMatchObject({ id: "toolu_1", input: { city: "Rome" } });
    expect(content[4]).toMatchObject({ id: "toolu_extra" });
  });

  it("keeps mid-history system rows in place instead of rewriting top-level system", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "Base prompt." },
      { role: "user", content: "start" },
      { role: "assistant", content: "ok" },
      { role: "system", content: "[notice] file changed" },
      { role: "user", content: "next" }
    ];
    const interleaved = toAnthropicMessages(history, {
      systemPlacement: "leading_or_interleaved"
    });
    expect(interleaved.system).toBe("Base prompt.");
    expect(interleaved.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "system",
      "user"
    ]);

    // Models without mid-conversation system rows fold the notice into the
    // user turn — still append-only, top-level system unchanged.
    const folded = toAnthropicMessages(history, { systemPlacement: "leading_only" });
    expect(folded.system).toBe("Base prompt.");
    expect(folded.messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(folded.messages[2]!.content)).toContain("[notice] file changed");
  });

  it("builds the same layout from a stream (signature_delta, redacted start)", () => {
    const layout = new AnthropicStreamLayout();
    layout.start(0, { type: "thinking", thinking: "", signature: "" });
    layout.delta(0, { type: "thinking_delta", thinking: "Check the " });
    layout.delta(0, { type: "thinking_delta", thinking: "weather first." });
    layout.delta(0, { type: "signature_delta", signature: "EqQBCgIYAh" });
    layout.stop(0);
    layout.start(1, REDACTED);
    layout.stop(1);
    layout.start(2, { type: "tool_use", id: "toolu_1", name: "weather", input: {} });
    layout.stop(2);
    expect(layout.finish()).toEqual([
      {
        wire: "anthropic-messages",
        origin: "",
        items: [THINKING, REDACTED, { type: "tool_use", id: "toolu_1" }]
      }
    ]);
  });

  it("records nothing for a turn without thinking", () => {
    const layout = new AnthropicStreamLayout();
    layout.start(0, { type: "text", text: "" });
    layout.delta(0, { type: "text_delta", text: "hi" });
    layout.stop(0);
    expect(layout.finish()).toBeUndefined();
  });
});

describe("anthropic prompt-cache breakpoints", () => {
  function parallelToolTurn(turn: number, calls: number): ProviderMessage[] {
    const ids = Array.from({ length: calls }, (_, i) => `call_${turn}_${i}`);
    return [
      {
        role: "assistant",
        content: "",
        tool_calls: ids.map((id) => ({
          id,
          type: "function" as const,
          function: { name: "read", arguments: "{}" }
        }))
      },
      ...ids.map((id) => ({ role: "tool" as const, tool_call_id: id, content: `out ${id}` }))
    ];
  }

  function render(history: ProviderMessage[]): AnthropicRequest {
    const body: AnthropicRequest = {
      model: "claude-sonnet-4-5",
      max_tokens: 1024,
      ...toAnthropicMessages(history),
      tools: [{ name: "read", input_schema: { type: "object" } }]
    } as AnthropicRequest;
    if (!body.system) delete body.system;
    applyPromptCaching(body);
    return body;
  }

  /** "message index:block index" of every message breakpoint. */
  function breakpoints(body: AnthropicRequest): string[] {
    const out: string[] = [];
    body.messages.forEach((message, m) => {
      if (typeof message.content === "string") return;
      message.content.forEach((block, b) => {
        if ((block as { cache_control?: unknown }).cache_control) out.push(`${m}:${b}`);
      });
    });
    return out;
  }

  function totalBreakpoints(body: AnthropicRequest): number {
    const system = Array.isArray(body.system)
      ? body.system.filter((block) => block.cache_control).length
      : 0;
    const tools = (body.tools ?? []).filter((tool) => tool.cache_control).length;
    return system + tools + breakpoints(body).length;
  }

  it("keeps the previous request's newest breakpoint so a 25-call turn still reads the cache", () => {
    const turn1: ProviderMessage[] = [
      { role: "system", content: "Be brief." },
      { role: "user", content: "inspect the repo" },
      ...parallelToolTurn(1, 3)
    ];
    const turn2 = [...turn1, ...parallelToolTurn(2, 25)];
    const first = render(turn1);
    const second = render(turn2);
    const previousNewest = breakpoints(first).at(-1)!;
    // The breakpoint the last request wrote is still marked (cache read) …
    expect(breakpoints(second)).toContain(previousNewest);
    // … and the newest one sits at the end of the history (cache write).
    const lastMessage = second.messages.length - 1;
    const lastContent = second.messages[lastMessage]!.content as unknown[];
    expect(breakpoints(second).at(-1)).toBe(`${lastMessage}:${lastContent.length - 1}`);
    expect(totalBreakpoints(second)).toBeLessThanOrEqual(4);
  });

  it("places only the newest message breakpoint on a first turn", () => {
    const body = render([
      { role: "system", content: "Be brief." },
      { role: "user", content: "hello" }
    ]);
    expect(breakpoints(body)).toEqual(["0:0"]);
    expect(totalBreakpoints(body)).toBe(3);
  });
});

describe("toAnthropicMessages user media", () => {
  const user = (content: NonNullable<ProviderMessage["content"]>): ProviderMessage => ({
    role: "user",
    content
  });

  it("splits a base64 data URL into media type and data, and keeps https URLs as URL sources", () => {
    const { messages } = toAnthropicMessages([
      user([
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
        { type: "image_url", image_url: { url: "https://example.test/cat.jpg" } }
      ])
    ]);
    expect(messages[0]?.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
      { type: "image", source: { type: "url", url: "https://example.test/cat.jpg" } }
    ]);
  });

  it("re-encodes a percent-encoded data URL instead of slicing garbage", () => {
    const { messages } = toAnthropicMessages([
      user([{ type: "image_url", image_url: { url: "data:image/gif,GIF89a%00" } }])
    ]);
    expect(messages[0]?.content).toEqual([
      {
        type: "image",
        source: {
          type: "base64",
          media_type: "image/gif",
          data: Buffer.from("GIF89a\u0000").toString("base64")
        }
      }
    ]);
  });

  it("drops a part of an unknown type instead of sending an empty text block", () => {
    const { messages } = toAnthropicMessages([
      user([{ type: "text", text: "look" }, { type: "input_audio" } as never])
    ]);
    expect(messages[0]?.content).toEqual([{ type: "text", text: "look" }]);
  });
});

describe("toAnthropicMessages trailing assistant turn", () => {
  const history: ProviderMessage[] = [
    { role: "system", content: "Be brief." },
    { role: "user", content: "Is the build green?" },
    { role: "assistant", content: "Yes, everything passes." }
  ];

  it("closes the request with a user turn when the model rejects a prefill, and logs it", () => {
    const written: string[] = [];
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    try {
      const { messages } = toAnthropicMessages(history, { acceptsAssistantPrefill: false });

      expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
      expect(messages[1]).toEqual({ role: "assistant", content: "Yes, everything passes." });
    } finally {
      stderr.mockRestore();
    }
    expect(written.join("")).toContain("[provider] anthropic request ended on an assistant turn");
  });

  it("leaves earlier turns byte-identical and sends a prefill where the model accepts one", () => {
    const closed = toAnthropicMessages(history, { acceptsAssistantPrefill: false }).messages;
    const open = toAnthropicMessages(history).messages;

    expect(open.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(JSON.stringify(closed.slice(0, open.length))).toBe(JSON.stringify(open));
  });

  it("adds nothing when the request already ends on a user turn", () => {
    const { messages } = toAnthropicMessages([...history, { role: "user", content: "Thanks" }], {
      acceptsAssistantPrefill: false
    });

    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(messages.at(-1)?.content).toBe("Thanks");
  });
});

describe("fromAnthropicResponse on a malformed body", () => {
  it("ignores a non-array content and non-object blocks", () => {
    expect(
      fromAnthropicResponse({ content: "oops", id: 5 }, "claude-fable-5-1").choices[0]!.message
        .content
    ).toBeNull();
    const mixed = fromAnthropicResponse(
      { content: [null, "x", { type: "text", text: "fine" }] },
      "claude-fable-5-1"
    );
    expect(mixed.choices[0]!.message.content).toBe("fine");
  });
});
