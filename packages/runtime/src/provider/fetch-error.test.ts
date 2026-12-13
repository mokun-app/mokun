import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { AnthropicGateway } from "./anthropic-gateway.js";
import { GeminiGateway } from "./gemini-gateway.js";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { describeFetchError, makeProviderHttpError } from "./openai-error-mapping.js";
import { isTransientProviderError } from "./hosted-transport-policy.js";
import type { ChatCompletionRequest } from "./openai-provider-types.js";

const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

async function closedPort(): Promise<number> {
  const port = await listen(() => undefined);
  const server = servers.pop()!;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const REQUEST: ChatCompletionRequest = {
  model: "test-model",
  messages: [{ role: "user", content: "hello" }]
};

type GatewayFactory = (baseUrl: string, requestTimeoutMs: number) => GatewayUnderTest;
interface GatewayUnderTest {
  createChatCompletion(request: ChatCompletionRequest, signal?: AbortSignal): Promise<unknown>;
  streamChatCompletion(
    request: ChatCompletionRequest,
    telemetry?: undefined,
    signal?: AbortSignal
  ): AsyncGenerator<unknown>;
}

const GATEWAYS: Array<[string, GatewayFactory]> = [
  [
    "openai-compatible",
    (baseUrl, requestTimeoutMs) =>
      new OpenAICompatibleGateway({
        baseUrl: `${baseUrl}/v1`,
        apiKey: "k",
        requestTimeoutMs,
        maxRetries: 0,
        retryBaseDelayMs: 1
      })
  ],
  [
    "anthropic",
    (baseUrl, requestTimeoutMs) =>
      new AnthropicGateway({
        baseUrl,
        apiKey: "k",
        requestTimeoutMs,
        maxRetries: 0,
        retryBaseDelayMs: 1
      })
  ],
  [
    "gemini",
    (baseUrl, requestTimeoutMs) =>
      new GeminiGateway({
        baseUrl,
        apiKey: "k",
        requestTimeoutMs,
        maxRetries: 0,
        retryBaseDelayMs: 1
      })
  ]
];

async function drain(stream: AsyncGenerator<unknown>): Promise<void> {
  for await (const chunk of stream) void chunk;
}

describe("describeFetchError", () => {
  const context = { baseUrl: "http://localhost:1", timeoutMs: 500 };

  it("voices an unreachable endpoint with the socket error code", () => {
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), { code: "ECONNREFUSED" })
    });
    const described = describeFetchError(refused, context);
    expect(described).toMatchObject({ name: "ProviderNetworkError" });
    expect((described as Error).message).toMatch(/Cannot reach the provider.*\(ECONNREFUSED\)/);
    expect(isTransientProviderError(described)).toBe(true);
  });

  it("an own-timeout abort carries no cause and is a timeout", () => {
    const abort = new DOMException("This operation was aborted", "AbortError");
    const stream = describeFetchError(abort, context) as Error;
    expect(stream.name).toBe("ProviderNetworkError");
    expect(stream.message).toMatch(/timed out after 500ms/);
    expect(stream).toMatchObject({ kind: "timeout" });
    const json = describeFetchError(abort, { ...context, nonStreaming: true }) as Error;
    expect(json.message).toMatch(/non-streaming/);
  });

  it("the caller's own abort is not a timeout", () => {
    const controller = new AbortController();
    controller.abort();
    const described = describeFetchError(new DOMException("aborted", "AbortError"), {
      ...context,
      externalSignal: controller.signal
    }) as Error;
    expect(described.name).toBe("Error");
    expect(described.message).toBe("Provider request aborted.");
  });

  it("leaves HTTP errors and unrelated errors alone", () => {
    const http = makeProviderHttpError(400, "bad", "{}");
    expect(describeFetchError(http, context)).toBe(http);
    const other = new SyntaxError("Unexpected token");
    expect(describeFetchError(other, context)).toBe(other);
  });
});

describe.each(GATEWAYS)("%s gateway transport failures", (_name, make) => {
  it("a refused connection is a transient ProviderNetworkError (stream and JSON)", async () => {
    const port = await closedPort();
    const gateway = make(`http://127.0.0.1:${port}`, 5_000);
    const json = await gateway.createChatCompletion(REQUEST).catch((error: unknown) => error);
    const stream = await drain(gateway.streamChatCompletion(REQUEST)).catch(
      (error: unknown) => error
    );
    for (const error of [json, stream]) {
      expect(error).toMatchObject({ name: "ProviderNetworkError" });
      expect((error as Error).message).toMatch(/Cannot reach the provider/);
      expect(isTransientProviderError(error)).toBe(true);
    }
  });

  it("a server that never answers is a timeout, not a bare AbortError", async () => {
    const port = await listen(() => undefined);
    const gateway = make(`http://127.0.0.1:${port}`, 150);
    const json = await gateway.createChatCompletion(REQUEST).catch((error: unknown) => error);
    const stream = await drain(gateway.streamChatCompletion(REQUEST)).catch(
      (error: unknown) => error
    );
    for (const error of [json, stream]) {
      expect(error).toMatchObject({ name: "ProviderNetworkError" });
      expect((error as Error).message).toMatch(/timed out after 150ms/);
    }
  });

  it("an HTTP error whose body never finishes still fails with its status", async () => {
    const port = await listen((_req, res) => {
      res.writeHead(503, { "content-type": "application/json" });
      res.write('{"error":');
    });
    const gateway = make(`http://127.0.0.1:${port}`, 200);
    const error = await drain(gateway.streamChatCompletion(REQUEST)).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 503 });
  });

  it("an HTTP error carries its body and diagnostics for the error classifier", async () => {
    const port = await listen((_req, res) => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end('{"error":{"type":"invalid_request_error","message":"bad field"}}');
    });
    const gateway = make(`http://127.0.0.1:${port}`, 5_000);
    const stream = await drain(gateway.streamChatCompletion(REQUEST)).catch((e: unknown) => e);
    const json = await gateway.createChatCompletion(REQUEST).catch((e: unknown) => e);
    for (const error of [stream, json]) {
      expect(error).toMatchObject({
        status: 400,
        providerBody: expect.stringContaining("bad field"),
        providerDiagnostics: { status: 400 }
      });
    }
  });

  it("the user's abort stops a pending JSON request without waiting for the timeout", async () => {
    const port = await listen(() => undefined);
    const gateway = make(`http://127.0.0.1:${port}`, 30_000);
    const controller = new AbortController();
    const pending = gateway.createChatCompletion(REQUEST, controller.signal);
    setTimeout(() => controller.abort(), 50);
    const started = Date.now();
    await expect(pending).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
