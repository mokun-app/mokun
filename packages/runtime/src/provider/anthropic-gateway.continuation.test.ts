import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";
import { AnthropicGateway } from "./anthropic-gateway.js";
import type { ProviderMessage } from "./openai-provider-types.js";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

// Event sequence from platform.claude.com/docs/en/build-with-claude/thinking
// ("Streaming thinking"): thinking_delta*, one signature_delta, then the rest.
const TOOL_TURN_EVENTS = [
  { type: "message_start", message: { id: "msg_1", content: [], usage: { input_tokens: 9 } } },
  {
    type: "content_block_start",
    index: 0,
    content_block: { type: "thinking", thinking: "", signature: "" }
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "thinking_delta", thinking: "Need the weather." }
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "signature_delta", signature: "EqQBCgIYAh" }
  },
  { type: "content_block_stop", index: 0 },
  {
    type: "content_block_start",
    index: 1,
    content_block: { type: "tool_use", id: "toolu_1", name: "weather", input: {} }
  },
  {
    type: "content_block_delta",
    index: 1,
    delta: { type: "input_json_delta", partial_json: '{"city":"Paris"}' }
  },
  { type: "content_block_stop", index: 1 },
  { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 12 } },
  { type: "message_stop" }
];

const FINAL_EVENTS = [
  { type: "message_start", message: { id: "msg_2", content: [], usage: { input_tokens: 20 } } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Sunny." } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
  { type: "message_stop" }
];

async function listen(
  onRequest: (body: Record<string, unknown>, headers: IncomingHttpHeaders) => unknown[]
): Promise<number> {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const events = onRequest(JSON.parse(raw) as Record<string, unknown>, req.headers);
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of events) {
        res.write(`event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
  });
  return new Promise<number>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") reject(new Error("Expected TCP address"));
      else resolve(address.port);
    });
  });
}

describe("AnthropicGateway lossless thinking round trip", () => {
  it("replays the signed thinking block with the tool_use it accompanied", async () => {
    const requests: Array<{ body: Record<string, unknown>; headers: IncomingHttpHeaders }> = [];
    const port = await listen((body, headers) => {
      requests.push({ body, headers });
      return requests.length === 1 ? TOOL_TURN_EVENTS : FINAL_EVENTS;
    });
    const gateway = new AnthropicGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "sk-ant-test",
      requestTimeoutMs: 30_000
    });
    const model = "claude-fable-5-1";
    const history: ProviderMessage[] = [
      { role: "system", content: "Be brief." },
      { role: "user", content: "Weather in Paris?" }
    ];

    const acc = new StreamAccumulator();
    for await (const chunk of gateway.streamChatCompletion({ model, messages: history })) {
      acc.append(chunk);
    }
    expect(acc.reasoningContent).toBe("Need the weather.");
    const continuation = acc.takeContinuation();
    expect(continuation?.[0]?.wire).toBe("anthropic-messages");
    history.push(
      {
        role: "assistant",
        tool_calls: acc.toolCalls,
        reasoning_content: acc.reasoningContent,
        continuation: continuation!
      },
      { role: "tool", tool_call_id: "toolu_1", content: "Sunny" },
      // A harness notice mid-history must not rewrite the top-level system.
      { role: "system", content: "[notice] weather tool is cached" }
    );

    for await (const chunk of gateway.streamChatCompletion({ model, messages: history })) {
      acc.append(chunk);
    }

    const second = requests[1]!;
    expect(second.headers["anthropic-beta"]).toBe("thinking-binding-controls-2026-08-01");
    expect((second.body.thinking as Record<string, unknown>).block_binding).toEqual({
      prefix_mismatch_behavior: "drop_block"
    });
    // Prompt caching is always on: the top-level system is one cacheable block.
    expect(second.body.system).toEqual([
      { type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } }
    ]);
    const messages = second.body.messages as Array<{ role: string; content: unknown }>;
    expect(messages[1]).toEqual({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "Need the weather.", signature: "EqQBCgIYAh" },
        { type: "tool_use", id: "toolu_1", name: "weather", input: { city: "Paris" } }
      ]
    });
    expect(messages[2]!.role).toBe("user");
    expect(messages[3]!.role).toBe("system");
    expect(JSON.stringify(second.body)).not.toContain('"continuation"');
  });
});

describe("AnthropicGateway assistant prefill", () => {
  const history: ProviderMessage[] = [
    { role: "system", content: "Be brief." },
    { role: "user", content: "Weather in Paris?" },
    { role: "assistant", content: "Sunny." }
  ];

  async function sentRoles(model: string): Promise<string[]> {
    const bodies: Array<Record<string, unknown>> = [];
    const port = await listen((body) => {
      bodies.push(body);
      return FINAL_EVENTS;
    });
    const gateway = new AnthropicGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "sk-ant-test",
      requestTimeoutMs: 30_000
    });
    for await (const chunk of gateway.streamChatCompletion({ model, messages: history })) {
      void chunk;
    }
    const messages = bodies[0]!.messages as Array<{ role: string }>;
    return messages.map((message) => message.role);
  }

  it("never ends a request to a model without prefill support on an assistant turn", async () => {
    expect(await sentRoles("claude-opus-5")).toEqual(["user", "assistant", "user"]);
  });

  it("leaves the request alone for a model that accepts a prefill", async () => {
    expect(await sentRoles("claude-sonnet-4-5")).toEqual(["user", "assistant"]);
  });
});
