import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import {
  OpenAICompatibleGateway,
  ProviderRequestLayoutError
} from "./openai-compatible-gateway.js";
import { normalizeProviderError } from "./provider-errors.js";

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
    server!.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

describe("provider request pre-send gate", () => {
  it("rejects a strict-local layout before createChatCompletion reaches fetch", async () => {
    let fetchHits = 0;
    server = createServer((_request, response) => {
      fetchHits += 1;
      response.writeHead(500).end();
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      requestTimeoutMs: 1_000,
      maxRetries: 2,
      systemPlacement: "leading_only"
    });

    const promise = gateway.createChatCompletion({
      model: "strict-local-model",
      messages: [
        { role: "system", content: "stable" },
        { role: "user", content: "hello" },
        { role: "bogus", content: "invalid role" } as never
      ]
    });

    await expect(promise).rejects.toBeInstanceOf(ProviderRequestLayoutError);
    await expect(promise).rejects.toMatchObject({ kind: "invalid_layout" });
    expect(fetchHits).toBe(0);
    await expect(promise.catch((error) => normalizeProviderError(error))).resolves.toMatchObject({
      kind: "invalid_layout"
    });
  });

  it("rejects a strict-local layout before streaming reaches fetch", async () => {
    let fetchHits = 0;
    server = createServer((_request, response) => {
      fetchHits += 1;
      response.writeHead(500).end();
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      requestTimeoutMs: 1_000,
      maxRetries: 2,
      systemPlacement: "leading_only"
    });

    const consume = async () => {
      for await (const _chunk of gateway.streamChatCompletion({
        model: "strict-local-model",
        messages: [
          { role: "system", content: "stable" },
          { role: "user", content: "hello" },
          { role: "bogus", content: "invalid role" } as never
        ]
      })) {
        // The request must fail before this loop can receive a chunk.
      }
    };

    await expect(consume()).rejects.toBeInstanceOf(ProviderRequestLayoutError);
    expect(fetchHits).toBe(0);
  });
});
