import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { AnthropicGateway } from "./anthropic-gateway.js";
import { prepareAnthropicBody, prepareAnthropicCacheRefresh } from "./anthropic-request-body.js";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

describe("AnthropicGateway prompt cache", () => {
  const gatewayFor = (baseUrl: string): AnthropicGateway =>
    new AnthropicGateway({ baseUrl, apiKey: "sk-ant-test", requestTimeoutMs: 1000, maxRetries: 0 });

  it("offers a refresh on Anthropic's own API only", () => {
    expect(gatewayFor("https://api.anthropic.com").promptCache?.lifetimeMs).toBe(300_000);
    expect(gatewayFor("https://proxy.example.com/anthropic").promptCache).toBeUndefined();
  });

  it("repeats the request without output and nothing else changed", () => {
    const request = {
      model: "claude-sonnet-5-6",
      max_tokens: 64_000,
      enable_thinking: true,
      tool_choice: "auto" as const,
      tools: [
        { type: "function" as const, function: { name: "read", description: "r", parameters: {} } }
      ],
      messages: [{ role: "user" as const, content: "hi" }]
    };
    const endpoint = { baseUrl: "https://api.anthropic.com", provider: "anthropic" };
    const { stream: _stream, ...sent } = prepareAnthropicBody(request, true, endpoint);
    expect(prepareAnthropicCacheRefresh(request, endpoint)).toEqual({ ...sent, max_tokens: 0 });
    expect(
      prepareAnthropicCacheRefresh({ ...request, tool_choice: "required" }, endpoint)
    ).toBeUndefined();
  });
});

describe("AnthropicGateway", () => {
  it("sends only Anthropic Messages fields (no OpenAI/local leaks)", async () => {
    let requestBody: Record<string, unknown> | undefined;
    server = createServer((req, res) => {
      if (req.url === "/v1/messages" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          requestBody = JSON.parse(body) as Record<string, unknown>;
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache"
          });
          // Minimal Anthropic SSE: message_start → content_block_delta → message_delta → message_stop
          const events = [
            {
              type: "message_start",
              message: {
                id: "msg_test",
                type: "message",
                role: "assistant",
                content: [],
                model: "claude-sonnet-4-5",
                stop_reason: null,
                usage: { input_tokens: 3, output_tokens: 0 }
              }
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" }
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: "hi" }
            },
            {
              type: "content_block_stop",
              index: 0
            },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn" },
              usage: { output_tokens: 1 }
            },
            { type: "message_stop" }
          ];
          for (const event of events) {
            res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          }
          res.end();
        });
        return;
      }
      res.writeHead(404).end();
    });
    const port = await new Promise<number>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => {
        const address = server!.address();
        if (!address || typeof address === "string") {
          reject(new Error("Expected TCP address"));
          return;
        }
        resolve(address.port);
      });
    });

    const gateway = new AnthropicGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "sk-ant-test",
      requestTimeoutMs: 1_200_000
    });

    const chunks = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "claude-sonnet-4-5",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "hello" }
      ],
      // Local/OpenAI-only fields that must never reach Anthropic:
      max_tokens: 8192,
      temperature: 0.4,
      presence_penalty: 1.5,
      top_k: 20,
      min_p: 0,
      seed: 42,
      cache_prompt: true,
      reasoning_effort: "high",
      thinking_budget: 2048,
      enable_thinking: true,
      chat_template_kwargs: { enable_thinking: true }
    } as any)) {
      chunks.push(chunk);
    }

    expect(requestBody).toBeTruthy();
    expect(Object.keys(requestBody!).sort()).toEqual(
      ["max_tokens", "messages", "model", "stream", "system", "temperature", "thinking"].sort()
    );
    expect(requestBody!.model).toBe("claude-sonnet-4-5");
    expect(requestBody!.thinking).toEqual({
      type: "enabled",
      budget_tokens: 2048,
      block_binding: { prefix_mismatch_behavior: "drop_block" }
    });
    // Prompt caching: system becomes a cacheable block, and the last message
    // gets a cache breakpoint so the next turn reads the prefix from cache.
    expect(requestBody!.system).toEqual([
      { type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } }
    ]);
    const messages = requestBody!.messages as Array<{ content: unknown }>;
    expect(messages[messages.length - 1]!.content).toEqual([
      { type: "text", text: "hello", cache_control: { type: "ephemeral" } }
    ]);
    expect(requestBody!.max_tokens).toBe(8192);
    expect(requestBody!.temperature).toBe(0.4);
    expect(requestBody!.stream).toBe(true);
    expect(requestBody!.cache_prompt).toBeUndefined();
    expect(requestBody!.reasoning_effort).toBeUndefined();
    expect(requestBody!.stream_options).toBeUndefined();
    expect(chunks.some((c) => c.choices[0]?.delta?.content === "hi")).toBe(true);
  });

  it("maps tool_choice required to Anthropic any", async () => {
    let requestBody: Record<string, unknown> | undefined;
    server = createServer((req, res) => {
      if (req.url === "/v1/messages" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          requestBody = JSON.parse(body) as Record<string, unknown>;
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache"
          });
          const events = [
            {
              type: "message_start",
              message: {
                id: "msg_test",
                type: "message",
                role: "assistant",
                content: [],
                model: "claude-sonnet-4-5",
                stop_reason: null,
                usage: { input_tokens: 1, output_tokens: 0 }
              }
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" }
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text: "ok" }
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn" },
              usage: { output_tokens: 1 }
            },
            { type: "message_stop" }
          ];
          for (const event of events) {
            res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          }
          res.end();
        });
        return;
      }
      res.writeHead(404).end();
    });
    const port = await new Promise<number>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => {
        const address = server!.address();
        if (!address || typeof address === "string") {
          reject(new Error("Expected TCP address"));
          return;
        }
        resolve(address.port);
      });
    });

    const gateway = new AnthropicGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "sk-ant-test",
      requestTimeoutMs: 1_200_000
    });

    for await (const _chunk of gateway.streamChatCompletion({
      model: "claude-sonnet-4-5",
      messages: [{ role: "user", content: "call a tool" }],
      tools: [
        {
          type: "function",
          function: { name: "workspace_read", parameters: { type: "object", properties: {} } }
        }
      ],
      tool_choice: "required",
      max_tokens: 256
    })) {
      // drain
    }

    expect(requestBody!.tool_choice).toEqual({ type: "any" });
    expect(requestBody!.system).toBeUndefined();
  });

  it("sends adaptive thinking + effort on Claude Fable (never budget_tokens or forced tools)", async () => {
    let requestBody: Record<string, unknown> | undefined;
    server = createServer((req, res) => {
      if (req.url === "/v1/messages" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          requestBody = JSON.parse(body) as Record<string, unknown>;
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache"
          });
          const events = [
            {
              type: "message_start",
              message: {
                id: "msg_fable",
                type: "message",
                role: "assistant",
                content: [],
                model: "claude-fable-5-1",
                stop_reason: null,
                usage: { input_tokens: 1, output_tokens: 0 }
              }
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "thinking", thinking: "" }
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: { type: "thinking_delta", thinking: "Checking the brief." }
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "content_block_start",
              index: 1,
              content_block: { type: "text", text: "" }
            },
            {
              type: "content_block_delta",
              index: 1,
              delta: { type: "text_delta", text: "ok" }
            },
            { type: "content_block_stop", index: 1 },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn" },
              usage: { output_tokens: 1 }
            },
            { type: "message_stop" }
          ];
          for (const event of events) {
            res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          }
          res.end();
        });
        return;
      }
      res.writeHead(404).end();
    });
    const port = await new Promise<number>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => {
        const address = server!.address();
        if (!address || typeof address === "string") {
          reject(new Error("Expected TCP address"));
          return;
        }
        resolve(address.port);
      });
    });

    const gateway = new AnthropicGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "sk-ant-test",
      requestTimeoutMs: 1_200_000
    });

    const chunks = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "claude-fable-5-1",
      messages: [{ role: "user", content: "hello" }],
      tools: [
        {
          type: "function",
          function: { name: "web_search", parameters: { type: "object", properties: {} } }
        }
      ],
      tool_choice: "required",
      temperature: 0.4,
      enable_thinking: true,
      reasoning_effort: "high",
      thinking_budget: 2048,
      max_tokens: 4096
    })) {
      chunks.push(chunk);
    }

    expect(requestBody!.thinking).toEqual({
      type: "adaptive",
      display: "summarized",
      block_binding: { prefix_mismatch_behavior: "drop_block" }
    });
    expect(requestBody!.output_config).toEqual({ effort: "high" });
    expect(requestBody!.temperature).toBeUndefined();
    expect(requestBody!.tool_choice).toEqual({ type: "auto" });
    expect(
      chunks.some((c) => c.choices[0]?.delta?.reasoning_content === "Checking the brief.")
    ).toBe(true);
    expect(chunks.some((c) => c.choices[0]?.delta?.content === "ok")).toBe(true);
  });
});
