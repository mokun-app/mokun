import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { resetWireSupportEvidence } from "./wire-support-evidence.js";

let server: Server | null = null;

afterEach(async () => {
  resetWireSupportEvidence();
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((error) => (error ? reject(error) : resolve()));
  });
  server = null;
});

describe("422 capability drop retry", () => {
  it("retries only after removing the rejected supported parameter", async () => {
    const networkInterfaces = await import("node:os").then(({ networkInterfaces }) =>
      networkInterfaces()
    );
    const lanIp = Object.values(networkInterfaces)
      .flat()
      .find((entry) => entry && entry.family === "IPv4" && !entry.internal)?.address;
    if (!lanIp) return;

    let hits = 0;
    const bodies: Array<Record<string, unknown>> = [];
    server = createServer((request, response) => {
      if (request.url !== "/v1/chat/completions") {
        response.writeHead(404).end();
        return;
      }
      let raw = "";
      request.on("data", (chunk) => {
        raw += chunk;
      });
      request.on("end", () => {
        bodies.push(JSON.parse(raw) as Record<string, unknown>);
        hits += 1;
        if (hits === 1) {
          response.writeHead(422, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: { param: "temperature" } }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            id: "completion-1",
            model: "qwen",
            choices: [{ index: 0, message: { role: "assistant", content: "ok" } }]
          })
        );
      });
    });
    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "0.0.0.0", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");

    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://${lanIp}:${address.port}/v1`,
      provider: "custom",
      apiKey: "test",
      requestTimeoutMs: 5_000,
      maxRetries: 1
    });
    await expect(
      gateway.createChatCompletion({
        model: "qwen",
        messages: [{ role: "user", content: "hello" }],
        temperature: 0.7
      })
    ).resolves.toMatchObject({ id: "completion-1" });

    expect(hits).toBe(2);
    expect(bodies[0]?.temperature).toBe(0.7);
    expect(bodies[1]?.temperature).toBeUndefined();

    // Learned: the next turn neither repeats the rejection nor flips bytes.
    await gateway.createChatCompletion({
      model: "qwen",
      messages: [{ role: "user", content: "again" }],
      temperature: 0.7
    });
    expect(hits).toBe(3);
    expect(bodies[2]?.temperature).toBeUndefined();
  });
});

const SSE_OK =
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "hi" } }] })}\n\n` +
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` +
  "data: [DONE]\n\n";

const TOKEN_LIMIT_REJECTION = JSON.stringify({
  error: {
    message:
      "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.",
    type: "invalid_request_error",
    param: "max_tokens",
    code: "unsupported_parameter"
  }
});

/** A host that serves a model Mokun has no family row for and wants the newer token-limit name. */
async function listenDemandingMaxCompletionTokens(
  bodies: Array<Record<string, unknown>>,
  options: { alwaysReject?: boolean } = {}
): Promise<number> {
  server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      bodies.push(body);
      if (options.alwaysReject || body.max_tokens !== undefined) {
        response.writeHead(400, { "content-type": "application/json" });
        response.end(TOKEN_LIMIT_REJECTION);
        return;
      }
      if (body.stream === true) {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.end(SSE_OK);
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: "completion-1",
          model: "acme-thinker-1",
          choices: [{ index: 0, message: { role: "assistant", content: "ok" } }]
        })
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", resolve);
  });
  const address = server!.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  return address.port;
}

const gatewayFor = (port: number) =>
  new OpenAICompatibleGateway({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    provider: "custom",
    apiKey: "test",
    requestTimeoutMs: 5_000,
    retryBaseDelayMs: 1,
    maxRetries: 1
  });

const REQUEST = {
  model: "acme-thinker-1",
  messages: [{ role: "user" as const, content: "hello" }],
  max_tokens: 512
};

describe("token-limit rename retry", () => {
  it("retries once with the demanded spelling and sends it from then on", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const gateway = gatewayFor(await listenDemandingMaxCompletionTokens(bodies));

    await expect(gateway.createChatCompletion(REQUEST)).resolves.toMatchObject({
      id: "completion-1"
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.max_tokens).toBe(512);
    expect(bodies[1]?.max_completion_tokens).toBe(512);
    expect("max_tokens" in (bodies[1] ?? {})).toBe(false);

    // Learned: the next turn sends the right name first time, byte-stable.
    await gateway.createChatCompletion({ ...REQUEST, messages: [...REQUEST.messages] });
    expect(bodies).toHaveLength(3);
    expect(JSON.stringify(bodies[2])).toBe(JSON.stringify(bodies[1]));
  });

  it("applies the learned rename to the streaming path too", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const gateway = gatewayFor(await listenDemandingMaxCompletionTokens(bodies));

    let text = "";
    for await (const chunk of gateway.streamChatCompletion(REQUEST)) {
      text += chunk.choices?.[0]?.delta?.content ?? "";
    }
    expect(text).toBe("hi");
    expect(bodies.map((body) => body.max_tokens ?? body.max_completion_tokens)).toEqual([512, 512]);
    expect(bodies[1]?.max_completion_tokens).toBe(512);

    await gateway.createChatCompletion(REQUEST);
    expect(bodies).toHaveLength(3);
    expect(bodies[2]?.max_completion_tokens).toBe(512);
  });

  it("gives up when the host keeps rejecting after the rename", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const gateway = gatewayFor(
      await listenDemandingMaxCompletionTokens(bodies, { alwaysReject: true })
    );

    await expect(gateway.createChatCompletion(REQUEST)).rejects.toThrow();
    // One original attempt, one renamed attempt: the rename is never retried again.
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.max_completion_tokens).toBe(512);
  });
});
