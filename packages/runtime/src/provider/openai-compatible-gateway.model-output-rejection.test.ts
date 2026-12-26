import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { OpenAICompatibleGateway, type ChatCompletionChunk } from "./openai-compatible-gateway.js";
import { ProviderStreamError } from "./openai-error-mapping.js";
import { isModelOutputRejection } from "./provider-error-classes.js";

/**
 * A server that parses the model's tool-call markup refuses a generation it
 * cannot turn into JSON arguments after the stream has started: HTTP 200, a
 * role chunk, the call header, then an error envelope. Before the stream starts
 * it is an HTTP 500 with the same envelope. Neither is a provider fault.
 */
let server: Server | null = null;

async function listen(server_: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server_.once("error", reject);
    server_.listen(0, "127.0.0.1", () => {
      const address = server_.address();
      if (!address || typeof address === "string") {
        reject(new Error("Expected TCP address"));
        return;
      }
      resolve(address.port);
    });
  });
}

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

const ENVELOPE = {
  error: {
    message: "model repeated tool parameter ops in a call of edit_document",
    type: "server_error",
    code: "invalid_model_output"
  }
};

const data = (payload: unknown): string =>
  `data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`;

const MID_STREAM_REJECTION =
  data({ choices: [{ index: 0, delta: { role: "assistant", content: "" } }] }) +
  data({
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            { index: 0, id: "call_1", type: "function", function: { name: "edit_document" } }
          ]
        }
      }
    ]
  }) +
  data({
    choices: [
      { index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '{"ops":[]' } }] } }
    ]
  }) +
  data(ENVELOPE) +
  data("[DONE]");

const SSE_OK =
  data({ choices: [{ index: 0, delta: { content: "hi" } }] }) +
  data({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) +
  data("[DONE]");

const makeGateway = (port: number) =>
  new OpenAICompatibleGateway({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: "test",
    requestTimeoutMs: 10_000,
    retryBaseDelayMs: 1,
    maxRetries: 2,
    circuitBreakerThreshold: 2
  });

async function drain(stream: AsyncGenerator<ChatCompletionChunk>): Promise<ChatCompletionChunk[]> {
  const chunks: ChatCompletionChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

const request = { model: "m", messages: [{ role: "user" as const, content: "x" }] };

describe("streamChatCompletion — refused model output", () => {
  it("surfaces a mid-stream refusal as a typed error, after the partial call, with no replay", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(MID_STREAM_REJECTION);
    });
    const gateway = makeGateway(await listen(server));
    const seen: ChatCompletionChunk[] = [];
    let thrown: unknown;
    try {
      for await (const chunk of gateway.streamChatCompletion(request)) seen.push(chunk);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ProviderStreamError);
    expect(thrown).toMatchObject({ providerCode: "invalid_model_output" });
    expect(isModelOutputRejection(thrown)).toBe(true);
    expect(seen.some((chunk) => chunk.choices[0]?.delta?.tool_calls?.length)).toBe(true);
    expect(hits).toBe(1);
  });

  it("does not blindly replay a pre-stream HTTP 500 refusal", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify(ENVELOPE));
    });
    const gateway = makeGateway(await listen(server));
    await expect(drain(gateway.streamChatCompletion(request))).rejects.toThrow(
      /invalid_model_output/
    );
    expect(hits).toBe(1);
  });

  it("never opens the circuit breaker: a model slip says nothing about provider health", async () => {
    // Pre-stream refusals: no 200 clears the failure history between them.
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      if (hits <= 3) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify(ENVELOPE));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_OK);
    });
    const gateway = makeGateway(await listen(server));
    for (let i = 0; i < 3; i++) {
      await expect(drain(gateway.streamChatCompletion(request))).rejects.toThrow(
        /invalid_model_output/
      );
    }
    const chunks = await drain(gateway.streamChatCompletion(request));
    expect(chunks.map((chunk) => chunk.choices[0]?.delta?.content ?? "").join("")).toBe("hi");
    expect(hits).toBe(4);
  });
});
