import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { AnthropicGateway } from "./anthropic-gateway.js";
import { GeminiGateway } from "./gemini-gateway.js";
import { isProviderHealthFailure, isTransientProviderError } from "./hosted-transport-policy.js";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import {
  ProviderNetworkError,
  ProviderRequestLayoutError,
  RequestPreparationError,
  preparingRequest
} from "./openai-error-mapping.js";
import type { ChatCompletionRequest, ProviderToolDefinition } from "./openai-provider-types.js";
import { normalizeProviderError } from "./provider-errors.js";
import type { ProviderGateway } from "../models/provider-types.js";

/** A tool whose schema cannot be read: the local request-building step throws, nothing is sent. */
function brokenToolRequest(
  model: string,
  reads: { count: number },
  fail: () => Error = () => new RangeError("schema walk exceeded the depth limit")
): ChatCompletionRequest {
  const tool: ProviderToolDefinition = {
    type: "function",
    function: {
      name: "read_notes",
      description: "Read the notes file.",
      get parameters(): Record<string, unknown> {
        reads.count += 1;
        throw fail();
      }
    }
  };
  return {
    model,
    messages: [{ role: "user", content: "hello" }],
    tools: [tool]
  };
}

function healthyRequest(model: string): ChatCompletionRequest {
  return { model, messages: [{ role: "user", content: "hello" }] };
}

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

/** A server that answers every request with `status` and counts the requests it saw. */
async function failingServer(status: number): Promise<{ port: number; hits: () => number }> {
  let hits = 0;
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      hits += 1;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invented rejection" } }));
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
  return { port, hits: () => hits };
}

async function drain(gateway: ProviderGateway, request: ChatCompletionRequest): Promise<unknown> {
  try {
    for await (const chunk of gateway.streamChatCompletion(request)) void chunk;
  } catch (error) {
    return error;
  }
  throw new Error("the stream was expected to fail");
}

interface GatewayCase {
  name: string;
  model: string;
  make: (port: number, maxRetries: number) => ProviderGateway;
}

const CASES: GatewayCase[] = [
  {
    name: "OpenAI-compatible (local)",
    model: "qwen3.6-35b-a3b",
    make: (port, maxRetries) =>
      new OpenAICompatibleGateway({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        apiKey: "test",
        requestTimeoutMs: 10_000,
        retryBaseDelayMs: 1,
        maxRetries
      })
  },
  {
    name: "OpenAI-compatible (hosted)",
    model: "gpt-5.1",
    make: (port, maxRetries) =>
      new OpenAICompatibleGateway({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        provider: "openai",
        apiKey: "test",
        requestTimeoutMs: 10_000,
        retryBaseDelayMs: 1,
        maxRetries
      })
  },
  {
    name: "Anthropic",
    model: "claude-sonnet-4-5",
    make: (port, maxRetries) =>
      new AnthropicGateway({
        baseUrl: `http://127.0.0.1:${port}`,
        apiKey: "sk-ant-test",
        requestTimeoutMs: 10_000,
        retryBaseDelayMs: 1,
        maxRetries
      })
  },
  {
    name: "Gemini",
    model: "gemini-3-pro-preview",
    make: (port, maxRetries) =>
      new GeminiGateway({
        baseUrl: `http://127.0.0.1:${port}/v1beta`,
        apiKey: "test-key",
        requestTimeoutMs: 10_000,
        retryBaseDelayMs: 1,
        maxRetries
      })
  }
];

describe.each(CASES)("$name: building the wire request", ({ model, make }) => {
  it("classifies a local throw before anything is sent as request_preparation", async () => {
    const { port, hits } = await failingServer(500);
    const reads = { count: 0 };
    const failure = await drain(make(port, 0), brokenToolRequest(model, reads));
    expect(failure).toBeInstanceOf(RequestPreparationError);
    expect((failure as RequestPreparationError).cause).toBeInstanceOf(RangeError);
    expect(normalizeProviderError(failure).kind).toBe("request_preparation");
    expect(hits()).toBe(0);
  });

  it("does not retry a build failure even when its cause is a transient network error", async () => {
    const { port, hits } = await failingServer(500);
    const transient = () => new ProviderNetworkError("connection reset while reading the schema");
    const single = { count: 0 };
    await drain(make(port, 0), brokenToolRequest(model, single, transient));
    const retried = { count: 0 };
    const failure = await drain(make(port, 3), brokenToolRequest(model, retried, transient));
    expect(failure).toBeInstanceOf(RequestPreparationError);
    expect(retried.count).toBe(single.count);
    expect(hits()).toBe(0);
  });

  it("classifies a local throw of the non-streaming call as request_preparation too", async () => {
    const { port, hits } = await failingServer(500);
    const failure = await make(port, 0)
      .createChatCompletion(brokenToolRequest(model, { count: 0 }))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RequestPreparationError);
    expect(hits()).toBe(0);
  });

  it.each([400, 500])(
    "keeps the provider classification of an HTTP %i from the call itself",
    async (status) => {
      const { port, hits } = await failingServer(status);
      const failure = await drain(make(port, 0), healthyRequest(model));
      expect(failure).not.toBeInstanceOf(RequestPreparationError);
      expect(hits()).toBeGreaterThan(0);
      expect(normalizeProviderError(failure).kind).not.toBe("request_preparation");
    }
  );
});

describe.each(CASES.filter(({ name }) => name === "Anthropic" || name === "Gemini"))(
  "$name: serializing the non-streaming body",
  ({ model, make }) => {
    it("classifies a serialization throw as request_preparation", async () => {
      const { port, hits } = await failingServer(500);
      const request = { ...healthyRequest(model), temperature: 1n as unknown as number };
      const failure = await make(port, 0)
        .createChatCompletion(request)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(RequestPreparationError);
      expect(hits()).toBe(0);
    });
  }
);

describe("a request-preparation failure in the retry policy", () => {
  const failure = new RequestPreparationError(
    new RangeError("schema walk exceeded the depth limit")
  );

  it("is deterministic, so never transient", () => {
    expect(isTransientProviderError(failure)).toBe(false);
  });

  it("says nothing about the provider's health", () => {
    expect(isProviderHealthFailure(failure)).toBe(false);
  });
});

describe("preparingRequest", () => {
  it("wraps a local throw once and returns a build result unchanged", () => {
    expect(preparingRequest(() => 7)).toBe(7);
    const cause = new TypeError("message list is not iterable");
    const failure = (() => {
      try {
        return preparingRequest(() => {
          throw cause;
        });
      } catch (error) {
        return error;
      }
    })();
    expect(failure).toBeInstanceOf(RequestPreparationError);
    expect((failure as RequestPreparationError).cause).toBe(cause);
  });

  it("leaves a layout verdict and a cancellation as they were", () => {
    const layout = new ProviderRequestLayoutError([{ code: "empty_messages" } as never]);
    expect(() =>
      preparingRequest(() => {
        throw layout;
      })
    ).toThrow(layout);
    const abort = Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    expect(() =>
      preparingRequest(() => {
        throw abort;
      })
    ).toThrow(abort);
  });
});
