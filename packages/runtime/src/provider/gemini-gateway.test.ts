import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse
} from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";
import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";
import { fetchContextWindow } from "../models/context-window-discovery.js";
import { parseGeminiModelServingCatalog } from "../models/serving-model-discovery.js";
import {
  getServingModelDescriptor,
  recordServingModelDescriptor,
  resetServingModelDescriptors
} from "../models/serving-model-registry.js";
import { GeminiGateway, isGeminiNativeBaseUrl } from "./gemini-gateway.js";
import { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import type { ProviderMessage } from "./openai-provider-types.js";
import { createGateway, getProviderConnectionInfo } from "./provider-factory.js";
import { getContinuationReplayOutcome, resetWireSupportEvidence } from "./wire-support-evidence.js";

let server: Server | null = null;

afterEach(async () => {
  resetServingModelDescriptors();
  resetWireSupportEvidence();
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server!.close((err) => (err ? reject(err) : resolve()));
  });
  server = null;
});

interface Seen {
  url: string;
  method: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

type Handler = (seen: Seen, attempt: number, res: ServerResponse) => void;

async function serve(handler: Handler): Promise<{ baseUrl: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const entry: Seen = {
        url: req.url ?? "",
        method: req.method ?? "",
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      };
      seen.push(entry);
      handler(entry, seen.length, res);
    });
  });
  const port = await new Promise<number>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      if (!address || typeof address === "string") reject(new Error("no port"));
      else resolve(address.port);
    });
  });
  return { baseUrl: `http://127.0.0.1:${port}/v1beta`, seen };
}

function sse(res: ServerResponse, chunks: Array<Record<string, unknown>>): void {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const chunk of chunks) res.write(`data: ${JSON.stringify(chunk)}\r\n\r\n`);
  res.end();
}

function gateway(baseUrl: string): GeminiGateway {
  return new GeminiGateway({
    baseUrl,
    apiKey: "test-key",
    requestTimeoutMs: 30_000,
    maxRetries: 2,
    retryBaseDelayMs: 1
  });
}

const MODEL = "gemini-3-pro-preview";

const TOOL_TURN = [
  {
    responseId: "resp-1",
    candidates: [{ content: { role: "model", parts: [{ text: "Need the file.", thought: true }] } }]
  },
  {
    responseId: "resp-1",
    candidates: [
      {
        content: {
          role: "model",
          parts: [
            { functionCall: { name: "read", args: { path: "a.ts" } }, thoughtSignature: "SIG-1" }
          ]
        },
        finishReason: "STOP"
      }
    ],
    usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 6, thoughtsTokenCount: 9 }
  }
];

const FINAL_TURN = [
  {
    responseId: "resp-2",
    candidates: [{ content: { role: "model", parts: [{ text: "Done." }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 70, candidatesTokenCount: 2 }
  }
];

describe("GeminiGateway streaming", () => {
  it("round-trips the thought signature with the call it accompanied", async () => {
    const { baseUrl, seen } = await serve((_seen, attempt, res) =>
      sse(res, attempt === 1 ? TOOL_TURN : FINAL_TURN)
    );
    const gw = gateway(baseUrl);
    const history: ProviderMessage[] = [
      { role: "system", content: "Be brief." },
      { role: "user", content: "Read a.ts" }
    ];
    const tools = [
      {
        type: "function" as const,
        function: {
          name: "read",
          parameters: { type: "object", properties: { path: { type: "string" } } }
        }
      }
    ];

    const acc = new StreamAccumulator();
    for await (const chunk of gw.streamChatCompletion({ model: MODEL, messages: history, tools })) {
      acc.append(chunk);
    }
    expect(acc.reasoningContent).toBe("Need the file.");
    expect(acc.toolCalls).toHaveLength(1);
    const callId = acc.toolCalls[0]!.id;
    expect(callId).toMatch(/^gcall_/);
    const continuation = acc.takeContinuation();
    expect(continuation?.[0]?.wire).toBe("gemini-parts");

    history.push(
      { role: "assistant", tool_calls: acc.toolCalls, continuation: continuation! },
      { role: "tool", tool_call_id: callId, content: "export {}" }
    );
    const second = new StreamAccumulator();
    for await (const chunk of gw.streamChatCompletion({ model: MODEL, messages: history, tools })) {
      second.append(chunk);
    }
    expect(second.content).toBe("Done.");

    const first = seen[0]!;
    expect(first.url).toBe(`/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`);
    expect(first.headers["x-goog-api-key"]).toBe("test-key");
    expect(first.headers.authorization).toBeUndefined();
    expect(first.body.systemInstruction).toEqual({ parts: [{ text: "Be brief." }] });

    const contents = seen[1]!.body.contents as Array<{ role: string; parts: unknown[] }>;
    expect(contents[1]).toEqual({
      role: "model",
      parts: [{ functionCall: { name: "read", args: { path: "a.ts" } }, thoughtSignature: "SIG-1" }]
    });
    expect(contents[2]).toEqual({
      role: "user",
      parts: [{ functionResponse: { name: "read", response: { output: "export {}" } } }]
    });
    expect(JSON.stringify(seen[1]!.body)).not.toContain("continuation");
    expect(getContinuationReplayOutcome(MODEL, { provider: "gemini", endpointUrl: baseUrl })).toBe(
      "accepted"
    );
  });

  it("retries a transient status before the first chunk, never a 400", async () => {
    const { baseUrl, seen } = await serve((_seen, attempt, res) => {
      if (attempt === 1) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE" } }));
        return;
      }
      sse(res, FINAL_TURN);
    });
    const acc = new StreamAccumulator();
    for await (const chunk of gateway(baseUrl).streamChatCompletion({
      model: MODEL,
      messages: [{ role: "user", content: "hi" }]
    })) {
      acc.append(chunk);
    }
    expect(acc.content).toBe("Done.");
    expect(seen).toHaveLength(2);

    server!.close();
    server = null;
    const bad = await serve((_seen, _attempt, res) => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT" } }));
    });
    const run = async () => {
      for await (const _chunk of gateway(bad.baseUrl).streamChatCompletion({
        model: MODEL,
        messages: [{ role: "user", content: "hi" }]
      })) {
        // drain
      }
    };
    await expect(run()).rejects.toMatchObject({ status: 400 });
    expect(bad.seen).toHaveLength(1);
  });

  it.each([
    ["without any newline", ""],
    ["with a single newline", "\n"]
  ])("parses a final finishReason event that ends the body %s", async (_label, tail) => {
    const { baseUrl, seen } = await serve((_seen, _attempt, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hel" }] } }] })}\r\n\r\n`
      );
      res.end(
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: "lo" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 }
        })}${tail}`
      );
    });
    const acc = new StreamAccumulator();
    for await (const chunk of gateway(baseUrl).streamChatCompletion({
      model: MODEL,
      messages: [{ role: "user", content: "hi" }]
    })) {
      acc.append(chunk);
    }
    expect(acc.content).toBe("Hello");
    expect(seen).toHaveLength(1);
  });

  it("raises a dropped connection when the body ends before a finishReason", async () => {
    const { baseUrl } = await serve((_seen, _attempt, res) =>
      sse(res, [{ candidates: [{ content: { parts: [{ text: "partial" }] } }] }])
    );
    const run = async () => {
      for await (const _chunk of gateway(baseUrl).streamChatCompletion({
        model: MODEL,
        messages: [{ role: "user", content: "hi" }]
      })) {
        // drain
      }
    };
    await expect(run()).rejects.toThrow(/connection lost/);
  });
});

describe("GeminiGateway non-streaming and models", () => {
  it("creates a completion through generateContent", async () => {
    const { baseUrl, seen } = await serve((_seen, _attempt, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(FINAL_TURN[0]));
    });
    const response = await gateway(baseUrl).createChatCompletion({
      model: MODEL,
      messages: [{ role: "user", content: "hi" }]
    });
    expect(seen[0]!.url).toBe(`/v1beta/models/${MODEL}:generateContent`);
    expect(response.choices[0]!.message.content).toBe("Done.");
    expect(response.usage?.prompt_tokens).toBe(70);
  });

  it("lists generateContent models and feeds inputTokenLimit to context discovery", async () => {
    const { baseUrl, seen } = await serve((_seen, _attempt, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            {
              name: "models/gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              inputTokenLimit: 1_048_576,
              thinking: true,
              supportedGenerationMethods: ["generateContent", "countTokens"]
            },
            { name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] }
          ]
        })
      );
    });
    const models = await gateway(baseUrl).listModels();
    expect(models.map((model) => model.id)).toEqual(["gemini-2.5-pro"]);
    expect(seen[0]!.headers["x-goog-api-key"]).toBe("test-key");
    expect(models[0]!.serving?.contextTokens.value).toBe(1_048_576);
    expect(getServingModelDescriptor(baseUrl, "gemini-2.5-pro")?.source).toBe("gemini-models");
  });

  it("context discovery falls back to the authenticated listing for a hosted URL", async () => {
    const hosted = "https://generativelanguage.googleapis.com/v1beta";
    const unauthenticated = async () => ({ ok: false, json: async () => ({}) });
    expect(
      await fetchContextWindow(hosted, "gemini-2.5-pro", { fetchImpl: unauthenticated })
    ).toBeUndefined();
    const descriptor = parseGeminiModelServingCatalog(
      { models: [{ name: "models/gemini-2.5-pro", inputTokenLimit: 1_048_576 }] },
      "gemini-2.5-pro"
    );
    recordServingModelDescriptor(hosted, descriptor!);
    expect(
      await fetchContextWindow(hosted, "gemini-2.5-pro", { fetchImpl: unauthenticated })
    ).toEqual({ contextTokens: 1_048_576, source: "provider-model" });
  });
});

describe("Gemini provider selection", () => {
  const settings = (partial: Partial<AppSettings>): AppSettings => ({
    ...defaultSettings,
    ...partial
  });

  it("builds the native gateway for provider=gemini", () => {
    const gw = createGateway(settings({ provider: "gemini", geminiApiKey: "k" }));
    expect(gw).toBeInstanceOf(GeminiGateway);
    expect(gw.getEndpointUrl?.()).toBe("https://generativelanguage.googleapis.com/v1beta");
    expect(gw.getProviderIdentity?.()).toBe("gemini");
    expect(getProviderConnectionInfo(settings({ provider: "gemini" })).baseUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta"
    );
  });

  it("routes a custom provider by URL: native API → Gemini, /openai compat → OpenAI", () => {
    const native = createGateway(
      settings({
        provider: "custom",
        customProviderBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
        customProviderApiKey: "k"
      })
    );
    expect(native).toBeInstanceOf(GeminiGateway);
    const compat = createGateway(
      settings({
        provider: "custom",
        customProviderBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        customProviderApiKey: "k"
      })
    );
    expect(compat).toBeInstanceOf(OpenAICompatibleGateway);
    expect(isGeminiNativeBaseUrl("https://generativelanguage.googleapis.com/v1beta/openai/")).toBe(
      false
    );
    expect(isGeminiNativeBaseUrl("https://api.openai.com/v1")).toBe(false);
  });
});

describe("GeminiGateway request shape", () => {
  it("encodes the model id in the path and sends no key header without a key", async () => {
    const { baseUrl, seen } = await serve((_seen, _attempt, res) =>
      sse(res, [
        {
          responseId: "r",
          candidates: [
            { content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP" }
          ]
        }
      ])
    );
    const keyless = new GeminiGateway({
      baseUrl,
      apiKey: "",
      requestTimeoutMs: 30_000,
      maxRetries: 0,
      retryBaseDelayMs: 1
    });
    for await (const chunk of keyless.streamChatCompletion({
      model: "my model/../x?y",
      messages: [{ role: "user", content: "hi" }]
    })) {
      expect(chunk).toBeDefined();
    }
    expect(seen[0]!.url).toBe(
      `/v1beta/models/${encodeURIComponent("my model/../x?y")}:streamGenerateContent?alt=sse`
    );
    expect(seen[0]!.headers["x-goog-api-key"]).toBeUndefined();
  });
});
