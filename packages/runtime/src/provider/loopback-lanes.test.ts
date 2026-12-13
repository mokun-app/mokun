import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";

let server: Server | null = null;
const openStreams: ServerResponse[] = [];

afterEach(async () => {
  for (const res of openStreams.splice(0)) res.end();
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
});

describe("loopback request lanes", () => {
  it("a model listing is answered while a generation stream holds the generation connection", async () => {
    let generations = 0;
    server = createServer((req, res) => {
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "local-model" }] }));
        return;
      }
      generations += 1;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        'data: {"choices":[{"index":0,"delta":{"content":"hi"},"finish_reason":null}]}\n\n'
      );
      openStreams.push(res);
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "k",
      requestTimeoutMs: 10_000,
      maxRetries: 0,
      retryBaseDelayMs: 1
    });

    const stream = gateway.streamChatCompletion({
      model: "local-model",
      messages: [{ role: "user", content: "hello" }]
    });
    const first = await stream.next();
    expect(first.done).toBe(false);
    expect(generations).toBe(1);

    const started = Date.now();
    const models = await gateway.listModels(true);
    expect(models.map((model) => model.id)).toContain("local-model");
    expect(Date.now() - started).toBeLessThan(2_000);

    openStreams.forEach((res) => res.end());
    await stream.return(undefined);
  });
});
