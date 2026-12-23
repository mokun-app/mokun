import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { modelDiscoveryTimeoutMs } from "./openai-model-catalog.js";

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

describe("OpenAICompatibleGateway", () => {
  it("negative-caches local model discovery failures", async () => {
    let modelHits = 0;
    server = createServer((req, res) => {
      if (req.url === "/v1/models") {
        modelHits += 1;
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "No models loaded" }));
        return;
      }
      res.writeHead(404).end();
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      requestTimeoutMs: 1_200_000
    });

    await expect(gateway.listModels()).resolves.toEqual([]);
    await expect(gateway.listModels()).resolves.toEqual([]);
    expect(modelHits).toBe(1);

    await expect(gateway.listModels(true)).resolves.toEqual([]);
    expect(modelHits).toBe(2);
  });

  it("sanitizes hosted OpenAI-compatible payloads per remote wire policy", async () => {
    let requestBody: Record<string, unknown> | undefined;
    let requestPath = "";
    const writeSse = (res: import("node:http").ServerResponse) => {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache"
      });
      res.write(
        [
          `data: ${JSON.stringify({
            choices: [{ index: 0, delta: { content: "hi" }, finish_reason: null }]
          })}`,
          "",
          "data: [DONE]",
          ""
        ].join("\n")
      );
      res.end();
    };
    const handleChat = (
      req: import("node:http").IncomingMessage,
      res: import("node:http").ServerResponse
    ) => {
      const path = req.url ?? "";
      if (
        (path === "/v1/chat/completions" ||
          path === "/chat/completions" ||
          path === "/v1/responses" ||
          path === "/responses") &&
        req.method === "POST"
      ) {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          requestPath = path;
          requestBody = JSON.parse(body) as Record<string, unknown>;
          writeSse(res);
        });
        return;
      }
      res.writeHead(404).end();
    };

    server = createServer(handleChat);
    const port = await new Promise<number>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "0.0.0.0", () => {
        const address = server!.address();
        if (!address || typeof address === "string") {
          reject(new Error("Expected TCP address"));
          return;
        }
        resolve(address.port);
      });
    });

    const loopbackGateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      requestTimeoutMs: 1_200_000
    });
    for await (const _chunk of loopbackGateway.streamChatCompletion({
      model: "gpt-4.1",
      messages: [{ role: "user", content: "hello" }]
    })) {
      // drain
    }
    const loopbackBody = requestBody;
    expect(loopbackBody?.cache_prompt).toBe(true);
    expect(loopbackBody?.stream_options).toEqual({ include_usage: true });

    const { networkInterfaces } = await import("node:os");
    const lanIp = Object.values(networkInterfaces())
      .flat()
      .find((entry) => entry && entry.family === "IPv4" && !entry.internal)?.address;
    if (!lanIp) throw new Error("expected a non-loopback IPv4 address for the remote mock");

    requestBody = undefined;
    const remoteGateway = new OpenAICompatibleGateway({
      baseUrl: `http://${lanIp}:${port}/v1`,
      apiKey: "sk-test",
      provider: "openai",
      requestTimeoutMs: 1_200_000
    });
    for await (const _chunk of remoteGateway.streamChatCompletion({
      model: "gpt-4.1",
      messages: [{ role: "user", content: "hello" }],
      presence_penalty: 1.5,
      reasoning_effort: "none"
    })) {
      // drain
    }
    const openaiBody = requestBody as Record<string, unknown> | undefined;
    expect(openaiBody?.cache_prompt).toBeUndefined();
    expect(openaiBody?.chat_template_kwargs).toBeUndefined();
    expect(openaiBody?.stream).toBe(true);
    expect(openaiBody?.stream_options).toEqual({ include_usage: true });
    expect(openaiBody?.presence_penalty).toBe(1.5);
    expect(openaiBody?.reasoning_effort).toBeUndefined();

    requestBody = undefined;
    const gpt5Gateway = new OpenAICompatibleGateway({
      baseUrl: `http://${lanIp}:${port}/v1`,
      apiKey: "sk-test",
      provider: "openai",
      requestTimeoutMs: 1_200_000
    });
    for await (const _chunk of gpt5Gateway.streamChatCompletion({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hello" }],
      max_tokens: 2048,
      temperature: 0.7,
      top_p: 0.9,
      presence_penalty: 1.5
    })) {
      // drain
    }
    const gpt5Body = requestBody as Record<string, unknown> | undefined;
    expect(gpt5Body?.max_tokens).toBeUndefined();
    expect(gpt5Body?.max_completion_tokens).toBe(2048);
    expect(gpt5Body?.temperature).toBeUndefined();
    expect(gpt5Body?.top_p).toBeUndefined();
    expect(gpt5Body?.presence_penalty).toBeUndefined();
    expect(gpt5Body?.cache_prompt).toBeUndefined();

    requestBody = undefined;
    for await (const _chunk of gpt5Gateway.streamChatCompletion({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hello" }],
      reasoning_effort: "low"
    })) {
      // drain
    }
    const gpt5EffortBody = requestBody as Record<string, unknown> | undefined;
    // Thinking-on GPT-5.6 uses Responses so effort + summaries actually land.
    expect(requestPath).toBe("/v1/responses");
    expect(gpt5EffortBody?.reasoning).toEqual({ effort: "low", summary: "auto" });
    expect(gpt5EffortBody?.store).toBe(false);
    expect(gpt5EffortBody?.reasoning_effort).toBeUndefined();

    requestBody = undefined;
    requestPath = "";
    for await (const _chunk of gpt5Gateway.streamChatCompletion({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hello" }],
      reasoning_effort: "low",
      enable_thinking: true,
      tools: [
        {
          type: "function",
          function: {
            name: "web_search",
            parameters: { type: "object", properties: {} }
          }
        }
      ]
    })) {
      // drain
    }
    const gpt5ToolsBody = requestBody as Record<string, unknown> | undefined;
    expect(requestPath).toBe("/v1/responses");
    expect(gpt5ToolsBody?.reasoning).toEqual({ effort: "low", summary: "auto" });
    expect(Array.isArray(gpt5ToolsBody?.tools)).toBe(true);

    requestBody = undefined;
    requestPath = "";
    for await (const _chunk of gpt5Gateway.streamChatCompletion({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hello" }],
      reasoning_effort: "none",
      enable_thinking: false,
      tools: [
        {
          type: "function",
          function: {
            name: "web_search",
            parameters: { type: "object", properties: {} }
          }
        }
      ]
    })) {
      // drain
    }
    const gpt5OffBody = requestBody as Record<string, unknown> | undefined;
    expect(requestPath).toBe("/v1/chat/completions");
    expect(gpt5OffBody?.reasoning_effort).toBe("none");

    requestBody = undefined;
    const geminiGateway = new OpenAICompatibleGateway({
      baseUrl: `http://${lanIp}:${port}/v1`,
      apiKey: "AIza-test",
      provider: "gemini",
      requestTimeoutMs: 1_200_000
    });
    for await (const _chunk of geminiGateway.streamChatCompletion({
      model: "gemini-2.5-flash",
      messages: [{ role: "user", content: "hello" }],
      presence_penalty: 1.5,
      reasoning_effort: "low"
    })) {
      // drain
    }
    const geminiBody = requestBody as Record<string, unknown> | undefined;
    expect(geminiBody?.cache_prompt).toBeUndefined();
    expect(geminiBody?.stream_options).toEqual({ include_usage: true });
    expect(geminiBody?.presence_penalty).toBeUndefined();
    // Gemini OpenAI-compat maps reasoning_effort → thinking_level/budget.
    expect(geminiBody?.reasoning_effort).toBe("low");
    expect(geminiBody?.stream).toBe(true);
  });

  it("streams LM Studio tool turns for Gemma 4 despite conservative model defaults", async () => {
    let requestBody: Record<string, unknown> | undefined;
    server = createServer((req, res) => {
      if (req.url === "/chat/completions" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          requestBody = JSON.parse(body) as Record<string, unknown>;
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache"
          });
          res.write(
            [
              `data: ${JSON.stringify({
                choices: [
                  {
                    index: 0,
                    delta: {
                      tool_calls: [
                        {
                          index: 0,
                          id: "call_0",
                          function: { name: "workspace_create", arguments: "{}" }
                        }
                      ]
                    },
                    finish_reason: "tool_calls"
                  }
                ]
              })}`,
              ""
            ].join("\n")
          );
          res.end();
        });
        return;
      }
      res.writeHead(404).end();
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}`,
      apiKey: "lm-studio",
      provider: "lmstudio",
      requestTimeoutMs: 1_200_000
    });

    const chunks = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "gemma-4-31b-it",
      messages: [{ role: "user", content: "create a file" }],
      tools: [
        {
          type: "function",
          function: {
            name: "workspace_create",
            description: "Create a file",
            parameters: { type: "object", properties: {} }
          }
        }
      ]
    })) {
      chunks.push(chunk);
    }

    expect(requestBody?.stream).toBe(true);
    expect(chunks[0]?.choices[0]?.delta?.tool_calls?.[0]?.function?.name).toBe("workspace_create");
  });

  it("sends Azure api-key auth and merges configured deployment ids ahead of /models", async () => {
    let seenApiKey = "";
    let seenAuth = "";
    server = createServer((req, res) => {
      if (req.url === "/openai/v1/models") {
        seenApiKey = String(req.headers["api-key"] ?? "");
        seenAuth = String(req.headers.authorization ?? "");
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              { id: "gpt-4o", object: "model" },
              { id: "my-coder", object: "model" }
            ]
          })
        );
        return;
      }
      res.writeHead(404).end();
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/openai/v1`,
      apiKey: "azure-key",
      requestTimeoutMs: 5_000,
      authStyle: "azure-api-key",
      configuredModelIds: ["my-coder", "planner"],
      provider: "azure"
    });

    const models = await gateway.listModels(true);
    expect(seenApiKey).toBe("azure-key");
    expect(seenAuth).toBe("Bearer azure-key");
    expect(models.map((m) => m.id)).toEqual(["my-coder", "planner", "gpt-4o"]);
  });

  it("returns configured Azure deployments when /models fails", async () => {
    server = createServer((_req, res) => {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "404", message: "Resource not found" } }));
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/openai/v1`,
      apiKey: "azure-key",
      requestTimeoutMs: 5_000,
      authStyle: "azure-api-key",
      configuredModelIds: ["deploy-a"],
      provider: "azure"
    });

    await expect(gateway.listModels(true)).resolves.toEqual([
      { id: "deploy-a", object: "model", ownedBy: "azure-deployment" }
    ]);
  });

  it("falls back to Chat Completions when /responses is missing", async () => {
    const paths: string[] = [];
    server = createServer((req, res) => {
      if (req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const path = req.url ?? "";
        paths.push(path);
        if (path.endsWith("/responses")) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "not found" }));
          return;
        }
        const parsed = JSON.parse(body) as { stream?: boolean };
        if (parsed.stream) {
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache"
          });
          res.write(
            [
              `data: ${JSON.stringify({
                choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }]
              })}`,
              "",
              "data: [DONE]",
              ""
            ].join("\n")
          );
          res.end();
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            id: "cmpl_1",
            model: "gpt-5.6-luna",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "ok" },
                finish_reason: "stop"
              }
            ]
          })
        );
      });
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      provider: "custom",
      requestTimeoutMs: 5_000
    });
    const chunks = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "gpt-5.6-luna",
      messages: [{ role: "user", content: "hi" }],
      enable_thinking: true,
      reasoning_effort: "medium",
      tools: [
        {
          type: "function",
          function: { name: "lookup", parameters: { type: "object" } }
        }
      ]
    })) {
      chunks.push(chunk);
    }
    expect(paths.some((path) => path.endsWith("/responses"))).toBe(true);
    expect(paths.some((path) => path.endsWith("/chat/completions"))).toBe(true);
    expect(chunks.some((chunk) => chunk.choices[0]?.delta?.content === "ok")).toBe(true);
  });

  it("falls back per request when another request on the same gateway used chat meanwhile", async () => {
    server = createServer((req, res) => {
      if (req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const path = req.url ?? "";
        if (path.endsWith("/responses")) {
          // Answer late, after the concurrent chat request has been rendered.
          setTimeout(() => {
            res.writeHead(404, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "not found" }));
          }, 80);
          return;
        }
        if (!(JSON.parse(body) as { stream?: boolean }).stream) {
          // Side probes (non-stream) get a plain completion.
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "cmpl_1",
              model: "gpt-5.6-luna",
              choices: [
                { index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }
              ]
            })
          );
          return;
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(
          [
            `data: ${JSON.stringify({
              choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }]
            })}`,
            "",
            "data: [DONE]",
            ""
          ].join("\n")
        );
      });
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      provider: "custom",
      requestTimeoutMs: 5_000
    });
    const drain = async (thinking: boolean): Promise<string> => {
      let text = "";
      for await (const chunk of gateway.streamChatCompletion({
        model: "gpt-5.6-luna",
        messages: [{ role: "user", content: "hi" }],
        enable_thinking: thinking,
        ...(thinking ? { reasoning_effort: "medium" as const } : {}),
        tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }]
      })) {
        text += chunk.choices[0]?.delta?.content ?? "";
      }
      return text;
    };
    // A starts on /responses; B (thinking off) renders chat while A waits.
    const [a, b] = await Promise.all([drain(true), drain(false)]);
    expect(a).toBe("ok");
    expect(b).toBe("ok");
  });

  it("streams a turn with tools from Mokun's own engine", async () => {
    const streamed: unknown[] = [];
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        streamed.push((JSON.parse(raw) as { stream?: boolean }).stream);
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const content of ["Looking", " it up"]) {
          res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`);
        }
        res.end(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`
        );
      });
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      provider: "mokun",
      requestTimeoutMs: 5_000
    });
    const pieces: string[] = [];
    for await (const chunk of gateway.streamChatCompletion({
      model: "acme/Finch-4B-GGUF:Q4_K_M",
      messages: [{ role: "user", content: "hi" }],
      tools: [{ type: "function", function: { name: "lookup", parameters: { type: "object" } } }]
    })) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) pieces.push(content);
    }
    expect(streamed).toEqual([true]);
    expect(pieces).toEqual(["Looking", " it up"]);
  });

  it("sends Ollama no runner options: its /v1 endpoint ignores them, so the body stays byte-stable", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        bodies.push(JSON.parse(raw) as Record<string, unknown>);
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }] })}\n\n`
        );
        res.end("data: [DONE]\n\n");
      });
    });
    const port = await listen(server);
    const ollama = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "",
      provider: "ollama",
      requestTimeoutMs: 30_000
    });
    const request = { model: "qwen3", messages: [{ role: "user" as const, content: "hi" }] };
    for (let turn = 0; turn < 2; turn += 1) {
      for await (const _chunk of ollama.streamChatCompletion(request)) {
        // drain
      }
    }
    expect(bodies[0]).not.toHaveProperty("options");
    expect(JSON.stringify(bodies[1])).toBe(JSON.stringify(bodies[0]));
  });
});

describe("OpenAICompatibleGateway probe headers", () => {
  it("hands metadata probes the same auth the chat requests send", () => {
    const keyed = new OpenAICompatibleGateway({
      baseUrl: "http://127.0.0.1:1235/v1",
      apiKey: "secret",
      requestTimeoutMs: 1_000
    });
    expect(keyed.getProbeHeaders()).toEqual({ authorization: "Bearer secret" });

    const keyless = new OpenAICompatibleGateway({
      baseUrl: "http://127.0.0.1:8080/v1",
      apiKey: " ",
      requestTimeoutMs: 1_000
    });
    expect(keyless.getProbeHeaders()).toEqual({});
  });
});

describe("OpenAICompatibleGateway model catalog validators", () => {
  function listingServer(
    handler: (ifNoneMatch: string | undefined) => { status: number; etag?: string; ids?: string[] }
  ) {
    const seen: Array<string | undefined> = [];
    server = createServer((req, res) => {
      const ifNoneMatch = req.headers["if-none-match"];
      seen.push(ifNoneMatch);
      const reply = handler(ifNoneMatch);
      res.writeHead(reply.status, {
        "content-type": "application/json",
        ...(reply.etag ? { etag: reply.etag } : {})
      });
      res.end(
        reply.status === 304
          ? undefined
          : JSON.stringify({ data: (reply.ids ?? []).map((id) => ({ id })) })
      );
    });
    return seen;
  }

  async function gatewayFor(server_: Server): Promise<OpenAICompatibleGateway> {
    const port = await listen(server_);
    return new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "test",
      requestTimeoutMs: 1_200_000
    });
  }

  it("revalidates with If-None-Match and keeps the listing on 304", async () => {
    const seen = listingServer((ifNoneMatch) =>
      ifNoneMatch === '"v1"' ? { status: 304 } : { status: 200, etag: '"v1"', ids: ["a", "b"] }
    );
    const gateway = await gatewayFor(server!);

    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "a" }, { id: "b" }]);
    const first = gateway.knownModelCatalog();
    expect(first).toMatchObject({ ids: ["a", "b"], etag: '"v1"' });

    await new Promise((resolve) => setTimeout(resolve, 5));
    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "a" }, { id: "b" }]);
    expect(seen).toEqual([undefined, '"v1"']);
    const second = gateway.knownModelCatalog();
    expect(second?.ids).toEqual(["a", "b"]);
    expect(second?.fetchedAt).toBeGreaterThan(first!.fetchedAt);
    expect(gateway.modelListFailure()).toBeUndefined();
  });

  it("replaces the listing when the validator no longer matches", async () => {
    let version = 1;
    listingServer((ifNoneMatch) =>
      ifNoneMatch === `"v${version}"`
        ? { status: 304 }
        : { status: 200, etag: `"v${version}"`, ids: [`m${version}`] }
    );
    const gateway = await gatewayFor(server!);

    await gateway.listModels(true);
    version = 2;
    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "m2" }]);
    expect(gateway.knownModelCatalog()?.etag).toBe('"v2"');
  });

  it("starts from a seeded listing without calling it live, and revalidates it", async () => {
    const seen = listingServer((ifNoneMatch) =>
      ifNoneMatch === '"seed"' ? { status: 304 } : { status: 200, ids: ["fresh"] }
    );
    const gateway = await gatewayFor(server!);
    gateway.seedModelCatalog({ models: [{ id: "cached" }], fetchedAt: 1_000, etag: '"seed"' });

    expect(gateway.knownModelCatalog()).toBeUndefined();
    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "cached" }]);
    expect(seen).toEqual(['"seed"']);
    expect(gateway.knownModelCatalog()).toMatchObject({ ids: ["cached"], etag: '"seed"' });
  });

  it("never lets a seed replace a listing the gateway already holds", async () => {
    listingServer(() => ({ status: 200, ids: ["live"] }));
    const gateway = await gatewayFor(server!);
    await gateway.listModels(true);

    gateway.seedModelCatalog({ models: [{ id: "cached" }], fetchedAt: 1_000 });

    await expect(gateway.listModels()).resolves.toEqual([{ id: "live" }]);
  });

  it("answers a failed refresh with the seeded list and says why it failed", async () => {
    listingServer(() => ({ status: 502 }));
    const gateway = await gatewayFor(server!);
    gateway.seedModelCatalog({ models: [{ id: "cached" }], fetchedAt: 1_000, etag: '"seed"' });

    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "cached" }]);
    expect(gateway.knownModelCatalog()).toBeUndefined();
    expect(gateway.modelListFailure()).toMatch(/502/);
    expect(gateway.modelListFailureStatus()).toBe(502);
  });

  it("gives a local server two seconds and a hosted catalog fifteen", () => {
    expect(modelDiscoveryTimeoutMs("http://localhost:1234/v1")).toBe(2_000);
    expect(modelDiscoveryTimeoutMs("http://127.0.0.1:8080/v1")).toBe(2_000);
    expect(modelDiscoveryTimeoutMs("https://api.example.test/v3")).toBe(15_000);
    expect(modelDiscoveryTimeoutMs("http://192.168.1.20:1234/v1")).toBe(15_000);
  });

  it("streams a loopback call that may not use a tool, and holds back one that may", async () => {
    const streamed: Array<boolean | undefined> = [];
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const stream = (JSON.parse(body) as { stream?: boolean }).stream;
        streamed.push(stream);
        const done = { index: 0, finish_reason: "stop" };
        if (stream) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.end(
            `data: ${JSON.stringify({ choices: [{ ...done, delta: { content: "ok" } }] })}\n\ndata: [DONE]\n\n`
          );
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ choices: [{ ...done, message: { role: "assistant", content: "ok" } }] })
        );
      });
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "local",
      provider: "custom",
      requestTimeoutMs: 60_000
    });
    const tool = {
      type: "function" as const,
      function: { name: "read", parameters: { type: "object" } }
    };
    for (const extra of [
      { tool_choice: "none" as const },
      { tool_choice: "auto" as const },
      { tool_choice: "none" as const, response_format: { type: "json_object" as const } }
    ]) {
      for await (const chunk of gateway.streamChatCompletion({
        model: "local/Inkling-2-Mini-Q4_K_M",
        messages: [{ role: "user", content: "hi" }],
        tools: [tool],
        ...extra
      })) {
        expect(chunk).toBeDefined();
      }
    }
    expect(streamed.map(Boolean)).toEqual([true, false, false]);
  });
});

describe("OpenAICompatibleGateway.updateConfig", () => {
  it("lets the stream idle timeout follow a changed request timeout until one is set", () => {
    const gateway = new OpenAICompatibleGateway({
      baseUrl: "http://127.0.0.1:1/v1",
      apiKey: "",
      requestTimeoutMs: 1000
    });
    const config = (gateway as any).config as {
      requestTimeoutMs: number;
      streamIdleTimeoutMs?: number;
    };
    gateway.updateConfig({ requestTimeoutMs: 5000 });
    expect(config.streamIdleTimeoutMs ?? config.requestTimeoutMs).toBe(5000);
    gateway.updateConfig({ streamIdleTimeoutMs: 9000 });
    gateway.updateConfig({ requestTimeoutMs: 2000 });
    expect(config.streamIdleTimeoutMs).toBe(9000);
  });

  it("rejects a chat body without choices and drops malformed model rows", async () => {
    server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        req.url === "/v1/models"
          ? JSON.stringify({ data: [{ id: "good" }, null, { id: 7 }, "x"] })
          : JSON.stringify({ id: "x" })
      );
    });
    const port = await listen(server);
    const gateway = new OpenAICompatibleGateway({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: "",
      requestTimeoutMs: 5000,
      maxRetries: 0
    });
    await expect(gateway.listModels(true)).resolves.toEqual([{ id: "good" }]);
    await expect(
      gateway.createChatCompletion({ model: "m", messages: [{ role: "user", content: "hi" }] })
    ).rejects.toThrow("choices");
  });
});
