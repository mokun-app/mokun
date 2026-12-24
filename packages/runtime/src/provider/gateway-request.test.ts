import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Agent } from "undici";
import { AnthropicGateway } from "./anthropic-gateway.js";
import {
  remoteFetchAgent,
  retireRemoteFetchAgent,
  jsonSseMapper,
  requestGatewayJson,
  streamSseRequest,
  type SseRequest
} from "./gateway-request.js";
import { GeminiGateway } from "./gemini-gateway.js";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import type { ChatCompletionRequest, ProviderConfig } from "./openai-provider-types.js";
import type { ProviderGateway } from "../models/provider-types.js";

let server: Server | null = null;
let requests = 0;

async function serve(
  handler: (req: IncomingMessage, res: ServerResponse) => void
): Promise<string> {
  requests = 0;
  server = createServer((req, res) => {
    requests += 1;
    handler(req, res);
  });
  return new Promise((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") return reject(new Error("no TCP address"));
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server!.close((e) => (e ? reject(e) : resolve())));
  server = null;
});

const sseHead = (res: ServerResponse) =>
  res.writeHead(200, { "content-type": "text/event-stream" });

function sseRequest(
  baseUrl: string,
  signal: AbortSignal | undefined,
  records: Array<Record<string, unknown>>,
  overrides: Partial<SseRequest<string>> = {}
): AsyncGenerator<string> {
  return streamSseRequest<string>({
    url: `${baseUrl}/stream`,
    headers: {},
    body: "{}",
    signal,
    dispatcher: remoteFetchAgent(),
    baseUrl,
    connectTimeoutMs: 5_000,
    idleTimeoutMs: () => 5_000,
    stallLabel: "Test",
    emptyBodyMessage: "empty",
    httpError: (status, body) => new Error(`HTTP ${status}: ${body}`),
    mapper: jsonSseMapper("test.sse-event", {
      record: (record) => {
        records.push(record);
        return [JSON.stringify(record)];
      },
      finish: () => []
    }),
    ...overrides
  });
}

async function drain<T>(stream: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of stream) out.push(item);
  return out;
}

describe("streamSseRequest", () => {
  it("skips null, numeric and unparsable events without throwing", async () => {
    const baseUrl = await serve((_req, res) => {
      sseHead(res);
      res.write("data: null\n\n");
      res.write("data: 42\n\n");
      res.write("data: [1,2]\n\n");
      res.write("data: {not json\n\n");
      res.write('data: {"n":1}\n\n');
      res.end();
    });
    const records: Array<Record<string, unknown>> = [];
    await expect(drain(sseRequest(baseUrl, undefined, records))).resolves.toEqual(['{"n":1}']);
    expect(records).toEqual([{ n: 1 }]);
  });

  it("issues no request for an already-aborted signal", async () => {
    const baseUrl = await serve((_req, res) => res.end());
    const controller = new AbortController();
    controller.abort();
    await expect(drain(sseRequest(baseUrl, controller.signal, []))).resolves.toEqual([]);
    expect(requests).toBe(0);
  });

  it("voices an idle stall with the wire's label and the idle budget", async () => {
    const baseUrl = await serve((_req, res) => sseHead(res).write('data: {"n":1}\n\n'));
    const thrown = await drain(
      sseRequest(baseUrl, undefined, [], { idleTimeoutMs: () => 60 })
    ).catch((error: unknown) => error);
    expect(thrown).toMatchObject({
      name: "ProviderNetworkError",
      message: "Test stream stalled for 60ms without sending data"
    });
  });

  it("ends quietly on a mid-stream abort and closes the connection", async () => {
    let closed!: () => void;
    const connectionClosed = new Promise<void>((resolve) => (closed = resolve));
    const baseUrl = await serve((_req, res) => {
      sseHead(res).write('data: {"n":1}\n\n');
      res.on("close", closed);
    });
    const controller = new AbortController();
    const seen: string[] = [];
    for await (const item of sseRequest(baseUrl, controller.signal, [])) {
      seen.push(item);
      controller.abort();
    }
    expect(seen).toEqual(['{"n":1}']);
    await connectionClosed;
  });
});

describe("requestGatewayJson", () => {
  it("rejects an already-aborted signal without a request", async () => {
    const baseUrl = await serve((_req, res) => res.end("{}"));
    const controller = new AbortController();
    controller.abort();
    await expect(
      requestGatewayJson({
        url: `${baseUrl}/x`,
        init: { method: "GET" },
        signal: controller.signal,
        timeoutMs: 5_000,
        baseUrl,
        dispatcher: remoteFetchAgent(),
        httpError: () => new Error("http")
      })
    ).rejects.toThrow("Provider request aborted.");
    expect(requests).toBe(0);
  });
});

describe("remote agent rotation", () => {
  const callOn = (baseUrl: string, dispatcher: ReturnType<typeof remoteFetchAgent>) =>
    requestGatewayJson({
      url: `${baseUrl}/x`,
      init: { method: "GET" },
      signal: undefined,
      timeoutMs: 5_000,
      baseUrl,
      dispatcher,
      httpError: (status) => Object.assign(new Error(`HTTP ${status}`), { status })
    }).catch((error: unknown) => error);

  it("retires the agent after a socket failure, closing it gracefully, once for concurrent failures", async () => {
    const baseUrl = await serve((req) => req.socket.destroy());
    const first = remoteFetchAgent();
    const close = vi.spyOn(first, "close");
    const errors = await Promise.all([callOn(baseUrl, first), callOn(baseUrl, first)]);
    expect(errors.every((e) => (e as Error).name === "ProviderNetworkError")).toBe(true);
    const second = remoteFetchAgent();
    expect(second).not.toBe(first);
    expect(close).toHaveBeenCalled();
    await callOn(baseUrl, first);
    expect(remoteFetchAgent()).toBe(second);
  });

  it("keeps the agent after an HTTP error answer", async () => {
    const baseUrl = await serve((_req, res) => {
      res.writeHead(500).end("boom");
    });
    const agent = remoteFetchAgent();
    const close = vi.spyOn(agent, "close");
    expect(await callOn(baseUrl, agent)).toMatchObject({ status: 500 });
    expect(remoteFetchAgent()).toBe(agent);
    expect(close).not.toHaveBeenCalled();
  });

  it("ignores a foreign agent", () => {
    expect(retireRemoteFetchAgent(new Agent())).toBe(false);
  });
});

const REQUEST: ChatCompletionRequest = {
  model: "m",
  messages: [{ role: "user", content: "hi" }]
};

const GATEWAYS: Array<[string, (config: ProviderConfig) => ProviderGateway, string]> = [
  ["anthropic", (c) => new AnthropicGateway(c), ""],
  ["gemini", (c) => new GeminiGateway(c), "/v1beta"],
  ["openai-compatible", (c) => new OpenAICompatibleGateway(c), "/v1"]
];

describe.each(GATEWAYS)("%s gateway with an already-aborted signal", (_name, make, prefix) => {
  const gatewayAt = (baseUrl: string) =>
    make({ baseUrl: `${baseUrl}${prefix}`, apiKey: "k", requestTimeoutMs: 5_000, maxRetries: 2 });

  it("sends no streaming request", async () => {
    const baseUrl = await serve((_req, res) => res.end());
    const controller = new AbortController();
    controller.abort();
    await expect(
      drain(gatewayAt(baseUrl).streamChatCompletion(REQUEST, undefined, controller.signal))
    ).resolves.toEqual([]);
    expect(requests).toBe(0);
  });

  it("sends no non-streaming request", async () => {
    const baseUrl = await serve((_req, res) => res.end("{}"));
    const controller = new AbortController();
    controller.abort();
    await expect(
      gatewayAt(baseUrl).createChatCompletion(REQUEST, controller.signal)
    ).rejects.toThrow("Provider request aborted.");
    expect(requests).toBe(0);
  });
});

describe("hosted wires skip a non-object SSE event", () => {
  it("anthropic: null and numeric events do not break the stream", async () => {
    const baseUrl = await serve((_req, res) => {
      sseHead(res);
      res.write("data: null\n\ndata: 7\n\n");
      for (const event of [
        {
          type: "message_start",
          message: { id: "m", usage: { input_tokens: 1, output_tokens: 0 } }
        },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
        { type: "message_stop" }
      ]) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    });
    const gateway = new AnthropicGateway({ baseUrl, apiKey: "k", requestTimeoutMs: 5_000 });
    const chunks = await drain(gateway.streamChatCompletion(REQUEST));
    expect(chunks.some((chunk) => chunk.choices?.[0]?.finish_reason === "stop")).toBe(true);
  });

  it("gemini: null and numeric events do not break the stream", async () => {
    const baseUrl = await serve((_req, res) => {
      sseHead(res);
      res.write("data: null\n\ndata: 7\n\n");
      res.write(
        `data: ${JSON.stringify({
          candidates: [
            { content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP" }
          ]
        })}\n\n`
      );
      res.end();
    });
    const gateway = new GeminiGateway({
      baseUrl: `${baseUrl}/v1beta`,
      apiKey: "k",
      requestTimeoutMs: 5_000
    });
    const chunks = await drain(gateway.streamChatCompletion(REQUEST));
    const text = chunks.map((chunk) => chunk.choices?.[0]?.delta?.content ?? "").join("");
    expect(text).toBe("ok");
  });
});
