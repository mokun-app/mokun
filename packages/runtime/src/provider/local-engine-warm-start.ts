/**
 * Gives a chat its beginning back from disk (`local-engine/saved-states.ts`)
 * before its first request in a freshly started engine: the conversation as
 * the engine last held it, else the instructions and tools every new chat opens
 * with. Those are read ahead and saved the first time, which costs nothing:
 * the request that follows goes on where they end.
 *
 * Whatever fails here only costs time: the engine then reads the whole text.
 */

import { DEFAULT_REQUEST_TIMEOUT_MS } from "@mokun/core";

import type { ModelStates } from "../local-engine/engine-types.js";
import type { SavedStates } from "../local-engine/saved-states.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { fetchGatewayJson, streamGatewaySse } from "./openai-gateway-http.js";
import { llamaSlotFile } from "../local-engine/llama-slot-client.js";
import type { StreamingTelemetryCallbacks } from "./openai-provider-types.js";
import { providerServerRoot } from "../models/provider-url-utils.js";

/** A shorter beginning is read about as fast as it is loaded; llama.cpp's own prompt cache draws the line here.
 * @provenance external */
const SHORTEST_HEAD_TOKENS = 1_024;

/** The engine process a request goes to. */
export interface WarmEngine {
  /** Another one after every start. */
  id: string;
  baseUrl: string;
  apiKey: string;
}

export interface WarmStartRequest {
  engine: WarmEngine;
  model: ModelStates;
  sessionId: string;
  /** The body the engine is about to be sent. */
  body: () => string;
  telemetry: StreamingTelemetryCallbacks | undefined;
  signal: AbortSignal | undefined;
}

export class WarmStart {
  private engineId = "";
  /** Chats and beginnings the running engine was given or has read. */
  private readonly known = new Set<string>();

  constructor(private readonly states: SavedStates) {}

  async before(request: WarmStartRequest): Promise<void> {
    if (request.engine.id !== this.engineId) {
      this.engineId = request.engine.id;
      this.known.clear();
    }
    const sessionKey = `session ${request.sessionId}`;
    if (!this.isNew(sessionKey)) return;
    try {
      const chat = this.states.chat(request.sessionId, request.model.owner);
      if (!(await this.load(request, chat))) await this.giveHead(request);
    } catch (error) {
      this.known.delete(sessionKey);
      request.signal?.throwIfAborted();
      noteSuppressedError("local-engine-warm-start", error, "best-effort");
    }
  }

  private isNew(key: string): boolean {
    if (this.known.has(key)) return false;
    this.known.add(key);
    return true;
  }

  private async giveHead(request: WarmStartRequest): Promise<void> {
    const { model } = request;
    const tokens = await headTokens(request);
    if (tokens.length < SHORTEST_HEAD_TOKENS) return;
    const head = this.states.head(tokens, model.owner);
    if (!this.isNew(head) || (await this.load(request, head))) return;
    const bytes = tokens.length * model.bytesPerToken;
    if (!(await this.states.hasRoomFor(bytes, model.mostBytes))) return;
    await read(request, tokens);
    const saved = await llamaSlotFile(request.engine.baseUrl, "save", head, {
      ...request.engine,
      waitForIdle: true
    });
    // Another chat's request may have come between: then the slot holds that one.
    if (!saved.ok || saved.nTokens !== tokens.length) return this.states.remove(head);
    await this.states.settle(head);
  }

  /** Loads a saved state into the engine; false when there is none, or it is of no use. */
  private async load(request: WarmStartRequest, name: string): Promise<boolean> {
    if (!this.states.has(name)) return false;
    // Loading replaces what the engine holds; any other text first makes it put that aside in memory.
    await read(request, FIRST_TOKEN);
    const loaded = await llamaSlotFile(request.engine.baseUrl, "restore", name, {
      ...request.engine,
      waitForIdle: true
    });
    if (loaded.ok) this.states.used(name);
    // Only a permanent client-side rejection means the saved state is unusable; transient busy/5xx errors keep it.
    else if (loaded.error === "HTTP 400" || loaded.error === "HTTP 422") this.states.remove(name);
    return loaded.ok;
  }
}

/** Any text: only that it is another one counts. */
const FIRST_TOKEN: readonly number[] = [0];

const headers = ({ engine }: WarmStartRequest) => ({ authorization: `Bearer ${engine.apiKey}` });

function http({ engine }: WarmStartRequest) {
  return {
    baseUrl: providerServerRoot(engine.baseUrl),
    requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS
  };
}

/**
 * Has the engine read these tokens and write nothing. Through its own endpoint:
 * for a model that sees images the OpenAI one takes text, not tokens.
 */
async function read(request: WarmStartRequest, prompt: readonly number[]): Promise<void> {
  const { telemetry, signal } = request;
  const chunks = streamGatewaySse({
    config: http(request),
    path: "/completion",
    serialized: JSON.stringify({
      prompt,
      n_predict: 0,
      cache_prompt: true,
      stream: true,
      return_progress: true
    }),
    headers: headers(request),
    abortSignal: signal,
    telemetry: telemetry?.onPromptProgress && { onPromptProgress: telemetry.onPromptProgress },
    onConnected: () => undefined
  });
  for await (const _ of chunks) signal?.throwIfAborted();
  signal?.throwIfAborted();
}

/** What the engine would read before the first message that is this chat's own. */
async function headTokens(request: WarmStartRequest): Promise<number[]> {
  const body: unknown = JSON.parse(request.body());
  const messages: unknown = isRecord(body) ? body.messages : undefined;
  if (!Array.isArray(messages)) return [];
  const own = messages.findIndex((message) => isRecord(message) && message.role !== "system");
  const shared: unknown[] = own < 0 ? messages : messages.slice(0, own);
  // The template decides where a message begins, so two that differ show where the shared part ends.
  const [one, other] = await Promise.all(
    ["x", "y"].map(async (content) => {
      const { prompt } = await ask<{ prompt: string }>(request, "/apply-template", {
        ...(body as Record<string, unknown>),
        messages: [...shared, { role: "user", content }]
      });
      const { tokens } = await ask<{ tokens: number[] }>(request, "/tokenize", {
        content: prompt,
        add_special: true,
        parse_special: true
      });
      return tokens;
    })
  );
  const end = one!.findIndex((token, index) => token !== other![index]);
  return one!.slice(0, Math.max(0, end));
}

function ask<T>(request: WarmStartRequest, endpoint: string, body: unknown): Promise<T> {
  return fetchGatewayJson<T>(
    http(request),
    headers(request),
    endpoint,
    { method: "POST", body: JSON.stringify(body) },
    DEFAULT_REQUEST_TIMEOUT_MS,
    request.signal
  );
}
