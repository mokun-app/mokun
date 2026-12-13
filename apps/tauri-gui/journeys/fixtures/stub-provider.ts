/**
 * Scripted OpenAI-compatible provider. The runtime talks to it over
 * `/v1/chat/completions` (streaming SSE) exactly as it would to a local
 * llama.cpp server; the script decides what each call answers, so a journey is
 * deterministic and offline.
 */

import http from "node:http";
import type { AddressInfo } from "node:net";

export interface StubToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface StubReply {
  text?: string;
  toolCalls?: StubToolCall[];
  /** Hold the response open for this long before answering (parallel-run journeys). */
  delayMs?: number;
}

export interface StubRequest {
  /** Text of the newest user message. */
  lastUser: string;
  /** Text of the newest tool result (the user's answer when the call was a question). */
  lastToolResult: string;
  /** The newest message is a tool result (the model is being resumed after a call). */
  afterTool: boolean;
  /** How many tool results the conversation holds so far. */
  toolResults: number;
  model: string;
  body: Record<string, unknown>;
}

export type StubScript = (request: StubRequest) => StubReply;

export interface StubProvider {
  baseUrl: string;
  requests: StubRequest[];
  close(): Promise<void>;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part && typeof part === "object" ? String((part as { text?: unknown }).text ?? "") : ""
    )
    .join("");
}

function describe(body: Record<string, unknown>): StubRequest {
  const messages = Array.isArray(body.messages)
    ? (body.messages as Array<Record<string, unknown>>)
    : [];
  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
  const last = messages[messages.length - 1];
  return {
    lastUser: contentText(lastUserMessage?.content),
    lastToolResult: last?.role === "tool" ? contentText(last.content) : "",
    afterTool: last?.role === "tool",
    toolResults: messages.filter((m) => m.role === "tool").length,
    model: String(body.model ?? ""),
    body
  };
}

const chunk = (delta: Record<string, unknown>, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: "chatcmpl-stub",
    object: "chat.completion.chunk",
    created: 0,
    model: "stub",
    choices: [{ index: 0, delta, finish_reason: finish }]
  })}\n\n`;

function streamReply(res: http.ServerResponse, reply: StubReply): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  res.write(chunk({ role: "assistant" }));
  for (const word of (reply.text ?? "").split(/(?<=\s)/)) {
    if (word) res.write(chunk({ content: word }));
  }
  (reply.toolCalls ?? []).forEach((call, index) => {
    res.write(
      chunk({
        tool_calls: [
          {
            index,
            id: `call_stub_${index}_${Math.random().toString(36).slice(2, 8)}`,
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.arguments) }
          }
        ]
      })
    );
  });
  res.write(chunk({}, reply.toolCalls?.length ? "tool_calls" : "stop"));
  res.write(
    `data: ${JSON.stringify({ id: "chatcmpl-stub", object: "chat.completion.chunk", created: 0, model: "stub", choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } })}\n\n`
  );
  res.end("data: [DONE]\n\n");
}

function jsonReply(res: http.ServerResponse, reply: StubReply): void {
  const toolCalls = (reply.toolCalls ?? []).map((call, index) => ({
    id: `call_stub_${index}_${Math.random().toString(36).slice(2, 8)}`,
    type: "function",
    function: { name: call.name, arguments: JSON.stringify(call.arguments) }
  }));
  res.writeHead(200, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      id: "chatcmpl-stub",
      object: "chat.completion",
      created: 0,
      model: "stub",
      choices: [
        {
          index: 0,
          finish_reason: toolCalls.length ? "tool_calls" : "stop",
          message: {
            role: "assistant",
            content: reply.text ?? null,
            ...(toolCalls.length ? { tool_calls: toolCalls } : {})
          }
        }
      ],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
    })
  );
}

export async function startStubProvider(
  script: StubScript,
  models: string[] = ["stub-model"]
): Promise<StubProvider> {
  const requests: StubRequest[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? "";
    if (req.method === "GET" && /\/models$/.test(url.split("?")[0] ?? "")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: models.map((id) => ({ id, object: "model", owned_by: "stub" }))
        })
      );
      return;
    }
    if (req.method === "POST" && /chat\/completions$/.test(url.split("?")[0] ?? "")) {
      const parts: Buffer[] = [];
      req.on("data", (part: Buffer) => parts.push(part));
      req.on("end", () => {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(Buffer.concat(parts).toString("utf8")) as Record<string, unknown>;
        } catch {
          // an unparsable body answers with the script's default
        }
        const request = describe(body);
        requests.push(request);
        const reply = script(request);
        const answer = () => {
          if (res.destroyed) return;
          if (body.stream) streamReply(res, reply);
          else jsonReply(res, reply);
        };
        if (reply.delayMs) setTimeout(answer, reply.delayMs);
        else answer();
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      })
  };
}
