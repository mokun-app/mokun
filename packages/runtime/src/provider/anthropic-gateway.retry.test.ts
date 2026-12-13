import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { AnthropicGateway } from "./anthropic-gateway.js";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

type Handler = (attempt: number, body: Record<string, unknown>, res: ServerResponse) => void;

async function serve(handler: Handler): Promise<{ port: number; attempts: () => number }> {
  let attempts = 0;
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      attempts += 1;
      handler(attempts, raw ? (JSON.parse(raw) as Record<string, unknown>) : {}, res);
    });
  });
  const port = await new Promise<number>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") return reject(new Error("no port"));
      resolve(address.port);
    });
  });
  return { port, attempts: () => attempts };
}

const START = {
  type: "message_start",
  message: { id: "m", type: "message", role: "assistant", content: [], usage: { input_tokens: 1 } }
};
const TEXT = { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } };
const END = {
  type: "message_delta",
  delta: { stop_reason: "end_turn" },
  usage: { output_tokens: 1 }
};

function sse(res: ServerResponse, events: Array<Record<string, unknown>>): void {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  res.end();
}

function gateway(port: number): AnthropicGateway {
  return new AnthropicGateway({
    baseUrl: `http://127.0.0.1:${port}`,
    apiKey: "sk-ant-test",
    requestTimeoutMs: 30_000,
    maxRetries: 2,
    retryBaseDelayMs: 1
  });
}

const REQUEST = {
  model: "claude-sonnet-4-5",
  messages: [
    { role: "system" as const, content: "Be brief." },
    { role: "user" as const, content: "hello" }
  ],
  tools: [
    {
      type: "function" as const,
      function: {
        name: "read",
        description: "Read",
        parameters: { type: "object", properties: {} }
      }
    }
  ]
};

async function collect(gw: AnthropicGateway): Promise<string> {
  let text = "";
  for await (const chunk of gw.streamChatCompletion(REQUEST)) {
    text += chunk.choices[0]?.delta?.content ?? "";
  }
  return text;
}

describe("AnthropicGateway caching and retries", () => {
  it("places cache breakpoints on tools, system and the last message without any opt-in flag", async () => {
    let body: Record<string, unknown> = {};
    const { port } = await serve((_n, b, res) => {
      body = b;
      sse(res, [START, TEXT, END]);
    });
    await collect(gateway(port));
    const tools = body.tools as Array<Record<string, unknown>>;
    expect(tools.at(-1)!.cache_control).toEqual({ type: "ephemeral" });
    expect(body.system).toEqual([
      { type: "text", text: "Be brief.", cache_control: { type: "ephemeral" } }
    ]);
    const messages = body.messages as Array<{ content: Array<Record<string, unknown>> }>;
    expect(messages.at(-1)!.content.at(-1)!.cache_control).toEqual({ type: "ephemeral" });
  });

  it("retries 429 honoring Retry-After before the first chunk", async () => {
    const { port, attempts } = await serve((n, _b, res) => {
      if (n === 1) {
        res.writeHead(429, { "retry-after": "0" }).end('{"type":"error"}');
        return;
      }
      sse(res, [START, TEXT, END]);
    });
    await expect(collect(gateway(port))).resolves.toBe("ok");
    expect(attempts()).toBe(2);
  });

  it("retries 529 overloaded", async () => {
    const { port, attempts } = await serve((n, _b, res) => {
      if (n < 3) {
        res.writeHead(529).end('{"type":"error","error":{"type":"overloaded_error"}}');
        return;
      }
      sse(res, [START, TEXT, END]);
    });
    await expect(collect(gateway(port))).resolves.toBe("ok");
    expect(attempts()).toBe(3);
  });

  it("does not retry a 400 request error", async () => {
    const { port, attempts } = await serve((_n, _b, res) => {
      res.writeHead(400).end('{"type":"error","error":{"type":"invalid_request_error"}}');
    });
    await expect(collect(gateway(port))).rejects.toThrow(/400/);
    expect(attempts()).toBe(1);
  });

  it("surfaces an SSE error event instead of completing silently", async () => {
    const { port } = await serve((_n, _b, res) => {
      sse(res, [
        START,
        TEXT,
        { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }
      ]);
    });
    await expect(collect(gateway(port))).rejects.toThrow(/overloaded_error/);
  });

  it("treats a body that ends before message_delta as a lost connection", async () => {
    const { port } = await serve((_n, _b, res) => {
      sse(res, [START, TEXT]);
    });
    await expect(collect(gateway(port))).rejects.toThrow(/connection lost/);
  });

  it.each([
    ["without any newline", ""],
    ["with a single newline", "\n"]
  ])("parses a final message_delta that ends the body %s", async (_label, tail) => {
    const { port, attempts } = await serve((_n, _b, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const event of [START, TEXT]) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end(`event: message_delta\ndata: ${JSON.stringify(END)}${tail}`);
    });
    const usages: Array<Record<string, unknown>> = [];
    const finishReasons: unknown[] = [];
    for await (const chunk of gateway(port).streamChatCompletion(REQUEST, {
      onProviderUsage: (usage) => usages.push({ ...usage })
    })) {
      finishReasons.push(chunk.choices[0]?.finish_reason);
    }
    expect(finishReasons).toContain("stop");
    expect(usages).toContainEqual({ completionTokens: 1 });
    expect(attempts()).toBe(1);
  });

  it("reports the whole prompt (input + cache reads + cache writes) once", async () => {
    const start = {
      type: "message_start",
      message: {
        id: "m",
        type: "message",
        role: "assistant",
        content: [],
        usage: {
          input_tokens: 12,
          cache_read_input_tokens: 40_000,
          cache_creation_input_tokens: 1_500
        }
      }
    };
    const { port } = await serve((_n, _b, res) => sse(res, [start, TEXT, END]));
    const prompts: number[] = [];
    const usages: Array<Record<string, unknown>> = [];
    for await (const _chunk of gateway(port).streamChatCompletion(REQUEST, {
      onPromptTokens: (count) => prompts.push(count),
      onProviderUsage: (usage) => usages.push({ ...usage })
    })) {
      // drain
    }
    expect(prompts).toEqual([41_512]);
    expect(usages).toEqual([
      { promptTokens: 41_512, cachedTokens: 40_000, cacheWriteTokens: 1_500 },
      { completionTokens: 1 }
    ]);
  });

  it("does not report the prompt of an attempt that was retried before any chunk", async () => {
    const { port, attempts } = await serve((n, _b, res) => {
      if (n === 1) {
        sse(res, [START, { type: "error", error: { type: "overloaded_error", message: "busy" } }]);
        return;
      }
      sse(res, [START, TEXT, END]);
    });
    const prompts: number[] = [];
    const firstTokens: number[] = [];
    let text = "";
    for await (const chunk of gateway(port).streamChatCompletion(REQUEST, {
      onPromptTokens: (count) => prompts.push(count),
      onFirstToken: (at) => firstTokens.push(at)
    })) {
      text += chunk.choices[0]?.delta?.content ?? "";
    }
    expect(text).toBe("ok");
    expect(attempts()).toBe(2);
    expect(prompts).toEqual([1]);
    expect(firstTokens).toHaveLength(1);
  });

  it("finishes on message_stop when a proxy omits message_delta", async () => {
    const { port } = await serve((_n, _b, res) => {
      sse(res, [START, TEXT, { type: "message_stop" }]);
    });
    const finishes: Array<string | null | undefined> = [];
    let text = "";
    for await (const chunk of gateway(port).streamChatCompletion(REQUEST)) {
      text += chunk.choices[0]?.delta?.content ?? "";
      if (chunk.choices[0]?.finish_reason) finishes.push(chunk.choices[0].finish_reason);
    }
    expect(text).toBe("ok");
    expect(finishes).toEqual(["stop"]);
  });
});
