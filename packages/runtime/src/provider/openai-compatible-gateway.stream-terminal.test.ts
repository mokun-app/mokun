import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { OpenAICompatibleGateway, type ChatCompletionChunk } from "./openai-compatible-gateway.js";

/**
 * End-of-body contract: a clean EOF with neither a terminal `finish_reason`
 * nor `[DONE]` used to be committed as a finished turn — truncated text or
 * half-streamed tool arguments. It must surface as a ProviderNetworkError
 * ("stream connection lost") that the gateway retries before the first chunk
 * and turn recovery owns after partial output.
 */
let server: Server | null = null;

async function serve(
  handler: (req: IncomingMessage, res: ServerResponse) => void
): Promise<number> {
  server = createServer(handler);
  return new Promise((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") return reject(new Error("no TCP address"));
      resolve(address.port);
    });
  });
}

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server!.close((e) => (e ? reject(e) : resolve())));
  server = null;
});

const data = (payload: unknown) =>
  `data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`;
const delta = (content: string) => data({ choices: [{ index: 0, delta: { content } }] });
const finish = data({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });

const gatewayAt = (port: number, maxRetries = 2) =>
  new OpenAICompatibleGateway({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    apiKey: "test",
    requestTimeoutMs: 10_000,
    retryBaseDelayMs: 1,
    maxRetries
  });

const request = { model: "m", messages: [{ role: "user" as const, content: "x" }] };

async function drain(
  stream: AsyncGenerator<ChatCompletionChunk>
): Promise<{ text: string; error?: Error }> {
  let text = "";
  try {
    for await (const chunk of stream) text += chunk.choices?.[0]?.delta?.content ?? "";
    return { text };
  } catch (error) {
    return { text, error: error as Error };
  }
}

function sseBodies(
  bodies: string[],
  contentType = "text/event-stream"
): { port: Promise<number>; hits: () => number } {
  let hits = 0;
  const port = serve((req, res) => {
    if (req.url !== "/v1/chat/completions") return void res.writeHead(404).end();
    const body = bodies[Math.min(hits, bodies.length - 1)]!;
    hits += 1;
    res.writeHead(200, { "content-type": contentType });
    res.end(body);
  });
  return { port, hits: () => hits };
}

describe("streamChatCompletion — terminal-event contract", () => {
  it("a clean EOF after partial output throws a resumable ProviderNetworkError, no replay", async () => {
    const { port, hits } = sseBodies([delta("par")]);
    const { text, error } = await drain(gatewayAt(await port).streamChatCompletion(request));
    expect(text).toBe("par");
    expect(error?.name).toBe("ProviderNetworkError");
    expect(error?.message).toMatch(/stream connection lost/i);
    expect(hits()).toBe(1);
  });

  it("a clean EOF before any output is retried like any pre-delivery transport failure", async () => {
    const { port, hits } = sseBodies(["", delta("ok") + finish + data("[DONE]")]);
    const { text, error } = await drain(gatewayAt(await port).streamChatCompletion(request));
    expect(error).toBeUndefined();
    expect(text).toBe("ok");
    expect(hits()).toBe(2);
  });

  it("accepts [DONE] without any finish_reason", async () => {
    const { port } = sseBodies([delta("hi") + data("[DONE]")]);
    await expect(drain(gatewayAt(await port).streamChatCompletion(request))).resolves.toEqual({
      text: "hi"
    });
  });

  it("accepts a finish_reason without [DONE]", async () => {
    const { port } = sseBodies([delta("hi") + finish]);
    await expect(drain(gatewayAt(await port).streamChatCompletion(request))).resolves.toEqual({
      text: "hi"
    });
  });

  it("parses a final terminal line that arrives without a trailing newline", async () => {
    const tail = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "!" }, finish_reason: "stop" }] })}`;
    const { port } = sseBodies([delta("hi") + tail]);
    await expect(drain(gatewayAt(await port).streamChatCompletion(request))).resolves.toEqual({
      text: "hi!"
    });
  });

  it("a user abort ends quietly, never as a lost connection", async () => {
    const port = await serve((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(delta("par"));
      // Never finishes; the caller aborts.
    });
    const controller = new AbortController();
    let text = "";
    let thrown: unknown;
    try {
      for await (const chunk of gatewayAt(port).streamChatCompletion(
        request,
        undefined,
        controller.signal
      )) {
        text += chunk.choices?.[0]?.delta?.content ?? "";
        controller.abort();
      }
    } catch (error) {
      thrown = error;
    }
    expect(text).toBe("par");
    expect(thrown).toBeUndefined();
    server?.closeAllConnections();
  });

  it("surfaces an error object sent as a plain JSON body, without a retry", async () => {
    const body = JSON.stringify({ error: { message: "model not loaded", code: "no_model" } });
    const { port, hits } = sseBodies([body], "application/json");
    const { text, error } = await drain(gatewayAt(await port).streamChatCompletion(request));
    expect(text).toBe("");
    expect(error?.message).toContain("model not loaded");
    expect(hits()).toBe(1);
  });

  it("delivers a completion sent as a plain JSON body as one answer", async () => {
    const body = JSON.stringify({
      id: "cmpl-1",
      choices: [
        { index: 0, message: { role: "assistant", content: "whole answer" }, finish_reason: "stop" }
      ]
    });
    const { port, hits } = sseBodies([body], "application/json");
    await expect(drain(gatewayAt(await port).streamChatCompletion(request))).resolves.toEqual({
      text: "whole answer"
    });
    expect(hits()).toBe(1);
  });
});
