import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { OpenAICompatibleGateway, type ChatCompletionChunk } from "./openai-compatible-gateway.js";

/**
 * The streaming path used to do a single `fetch`, so a transient 502 killed the
 * whole run — while the very same status code was retried on the non-streaming
 * path. Measured: five `socket hang up` failures in one day, all rejected in
 * 17–49 ms, two of which aborted an eval task.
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

const SSE_OK =
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "hi" } }] })}\n\n` +
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` +
  "data: [DONE]\n\n";

const makeGateway = (port: number, maxRetries = 2) =>
  new OpenAICompatibleGateway({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: "test",
    requestTimeoutMs: 10_000,
    retryBaseDelayMs: 1,
    maxRetries
  });

async function collect(stream: AsyncGenerator<ChatCompletionChunk>): Promise<string> {
  let text = "";
  for await (const chunk of stream) {
    text += chunk.choices?.[0]?.delta?.content ?? "";
  }
  return text;
}

describe("streamChatCompletion — transient retry before first chunk", () => {
  it("retries a 502 that arrives before any output and succeeds", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      if (hits === 1) {
        res.writeHead(502, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Bad Gateway" }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_OK);
    });
    const gateway = makeGateway(await listen(server));

    await expect(
      collect(
        gateway.streamChatCompletion({ model: "m", messages: [{ role: "user", content: "x" }] })
      )
    ).resolves.toBe("hi");
    expect(hits).toBe(2);
  });

  it("gives up after the configured attempts instead of retrying forever", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Bad Gateway" }));
    });
    const gateway = makeGateway(await listen(server), 2);

    await expect(
      collect(
        gateway.streamChatCompletion({ model: "m", messages: [{ role: "user", content: "x" }] })
      )
    ).rejects.toThrow();
    expect(hits).toBe(3); // maxRetries 2 → three attempts total
  });

  it("does NOT retry once output has been delivered — a replay would duplicate it", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      res.writeHead(200, { "content-type": "text/event-stream" });
      // One real chunk, then kill the connection mid-stream.
      res.write(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "par" } }] })}\n\n`
      );
      setTimeout(() => res.destroy(), 10);
    });
    const gateway = makeGateway(await listen(server));

    let delivered = "";
    try {
      for await (const chunk of gateway.streamChatCompletion({
        model: "m",
        messages: [{ role: "user", content: "x" }]
      })) {
        delivered += chunk.choices?.[0]?.delta?.content ?? "";
      }
    } catch {
      // Loopback uses Connection: close; some stacks surface destroy() as a
      // thrown network error, others as a clean EOF. Either is fine — the
      // invariant is that we must not open a second attempt after "par".
    }

    expect(delivered).toBe("par");
    // Exactly one attempt: replaying here would emit "par" twice.
    expect(hits).toBe(1);
  });

  it("does not retry a non-transient status", async () => {
    let hits = 0;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      hits += 1;
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "bad request" }));
    });
    const gateway = makeGateway(await listen(server));

    await expect(
      collect(
        gateway.streamChatCompletion({ model: "m", messages: [{ role: "user", content: "x" }] })
      )
    ).rejects.toThrow();
    expect(hits).toBe(1);
  });

  it("loopback requests send Connection: close so idle sockets are not reused (5-18)", async () => {
    let connectionHeader: string | string[] | undefined;
    server = createServer((req, res) => {
      if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
      connectionHeader = req.headers.connection;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(SSE_OK);
    });
    const gateway = makeGateway(await listen(server));

    await collect(
      gateway.streamChatCompletion({ model: "m", messages: [{ role: "user", content: "x" }] })
    );
    expect(String(connectionHeader ?? "").toLowerCase()).toBe("close");
  });
});
