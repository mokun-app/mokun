/**
 * Gemini `generateContent` content wire — ProviderMessage ⇄ Gemini contents.
 *
 * Mirrors `anthropic-content-wire.ts`: the gateway records an assistant turn's
 * native part layout (thought / text / functionCall, each with its
 * `thoughtSignature`) as a `gemini-parts` continuation and renders it back
 * unchanged to the identical endpoint + model. Signatures never derive from
 * `reasoning_content`. A current-turn function call with no recorded
 * signature (another model, the OpenAI-compat wire, a restored session) gets
 * the documented "cannot be provided" value — Gemini 3 400s a missing one
 * (ai.google.dev/gemini-api/docs/generate-content/thought-signatures).
 *
 * Gemini function calls carry no id on this API, so Mokun synthesizes a
 * deterministic one from the response id + call position (`gcall_…`); a
 * native id, when present, is kept and sent back on call and response.
 * System rows: the leading ones become `systemInstruction`; later ones are
 * folded into the user turn (append-only, `renderStrictLocalMessageSequence`).
 */

import { createHash } from "node:crypto";
import {
  messageContentText,
  type ProviderMessage,
  type ProviderToolCall,
  type ProviderToolDefinition
} from "./openai-provider-types.js";
import { renderStrictLocalMessageSequence } from "../agent/orchestrator/history-message-sanitizer.js";
import {
  replayableContinuationItems,
  type ContinuationItem,
  type ProviderContinuation
} from "./provider-continuation.js";
import { parseDataUrl } from "./data-url.js";
import { toGeminiParameters } from "./gemini-schema.js";
import type { GeminiThinkingConfig } from "./gemini-thinking-wire.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asScalarString } from "../utils/unknown-record.js";

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: { mimeType: string; data: string };
  fileData?: { mimeType?: string; fileUri: string };
  functionCall?: { name: string; args: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface GeminiFunctionDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: Array<{ text: string }> };
  tools?: Array<{ functionDeclarations: GeminiFunctionDeclaration[] }>;
  toolConfig?: { functionCallingConfig: { mode: "AUTO" | "ANY" | "NONE" } };
  generationConfig?: {
    maxOutputTokens?: number;
    temperature?: number;
    topP?: number;
    thinkingConfig?: GeminiThinkingConfig;
  };
}

/** Documented signature value for "a signature cannot be provided". */
export const GEMINI_SKIP_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

const SYNTHESIZED_CALL_PREFIX = "gcall_";

/** Deterministic id for a Gemini function call that arrived without one. */
export function synthesizeGeminiCallId(responseKey: string, position: number): string {
  const digest = createHash("sha256").update(`${responseKey}\n${position}`).digest("hex");
  return `${SYNTHESIZED_CALL_PREFIX}${digest.slice(0, 24)}`;
}

function nativeCallId(id: string): string | undefined {
  return id && !id.startsWith(SYNTHESIZED_CALL_PREFIX) ? id : undefined;
}

// ── Continuation (native part layout) ─────────────────────────────────────────

/**
 * Stream-safe part layout builder. Text deltas of one kind (thought vs answer)
 * accumulate into one part until a `thoughtSignature` closes it — Gemini
 * streams a signature at the END of the logical part, sometimes on an empty
 * text part. A functionCall is recorded as a reference to the Mokun call id;
 * the executed call (after inbound rewrites) supplies name + args on replay.
 */
export class GeminiPartsLayout {
  readonly #items: Record<string, unknown>[] = [];
  #open: Record<string, unknown> | undefined;

  text(part: GeminiPart): void {
    const thought = part.thought === true;
    const text = typeof part.text === "string" ? part.text : "";
    const open = this.#open;
    if (open && (open.thought === true) === thought) {
      open.text = `${asScalarString(open.text)}${text}`;
    } else {
      this.#close();
      this.#open = { text, ...(thought ? { thought: true } : {}) };
    }
    if (part.thoughtSignature) {
      this.#open!.thoughtSignature = part.thoughtSignature;
      this.#close();
    }
  }

  functionCall(callId: string, signature: string | undefined): void {
    this.#close();
    this.#items.push({
      functionCallRef: callId,
      ...(signature ? { thoughtSignature: signature } : {})
    });
  }

  #close(): void {
    if (this.#open) this.#items.push(this.#open);
    this.#open = undefined;
  }

  /** The turn's layout — only when it carries a signature (nothing else is lost). */
  finish(): ProviderContinuation[] | undefined {
    this.#close();
    if (!this.#items.some((item) => typeof item.thoughtSignature === "string")) return undefined;
    const items: ContinuationItem[] = this.#items.filter(
      // A thought summary without a signature is display text, not state.
      (item) =>
        typeof item.thoughtSignature === "string" ||
        item.functionCallRef !== undefined ||
        (item.thought !== true && asScalarString(item.text).length > 0)
    );
    return [{ wire: "gemini-parts", origin: "", items }];
  }
}

// ── Request rendering ─────────────────────────────────────────────────────────

function parseArgs(call: ProviderToolCall): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(call.function.arguments || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch (error) {
    noteSuppressedError("gemini-content-wire.parseArgs", error, "probe");
    return {};
  }
}

function functionCallPart(call: ProviderToolCall, signature?: string): GeminiPart {
  const id = nativeCallId(call.id);
  return {
    functionCall: { name: call.function.name, args: parseArgs(call), ...(id ? { id } : {}) },
    ...(signature ? { thoughtSignature: signature } : {})
  };
}

function guessMimeType(url: string): string {
  const ext = /\.([a-z0-9]+)(?:$|[?#])/i.exec(url)?.[1]?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "pdf") return "application/pdf";
  return "image/jpeg";
}

function userParts(msg: ProviderMessage): GeminiPart[] {
  if (typeof msg.content === "string") return msg.content ? [{ text: msg.content }] : [];
  if (!Array.isArray(msg.content)) return [];
  const parts: GeminiPart[] = [];
  for (const item of msg.content) {
    if (item.type === "text") {
      if (item.text) parts.push({ text: item.text });
      continue;
    }
    const url = item.image_url.url;
    const inline = parseDataUrl(url);
    if (inline) {
      parts.push({ inlineData: { mimeType: inline.mediaType, data: inline.base64 } });
    } else {
      parts.push({ fileData: { mimeType: guessMimeType(url), fileUri: url } });
    }
  }
  return parts;
}

/** Replay the native layout, pairing call refs with the executed calls. */
function replayLayout(
  layout: readonly ContinuationItem[],
  toolCalls: readonly ProviderToolCall[]
): GeminiPart[] {
  const pending = new Map(toolCalls.map((call) => [call.id, call] as const));
  const parts: GeminiPart[] = [];
  for (const item of layout) {
    if (item.functionCallRef !== undefined) {
      const call = pending.get(asScalarString(item.functionCallRef));
      if (!call) continue;
      pending.delete(call.id);
      const signature =
        typeof item.thoughtSignature === "string" ? item.thoughtSignature : undefined;
      parts.push(functionCallPart(call, signature));
      continue;
    }
    parts.push({ ...item } as GeminiPart);
  }
  for (const call of pending.values()) parts.push(functionCallPart(call));
  return parts;
}

function assistantParts(
  msg: ProviderMessage,
  origin: string | undefined,
  currentTurn: boolean
): GeminiPart[] {
  const layout = origin ? replayableContinuationItems(msg, "gemini-parts", origin) : undefined;
  if (layout) return replayLayout(layout, msg.tool_calls ?? []);
  const parts: GeminiPart[] = [];
  const text = messageContentText(msg.content);
  if (text) parts.push({ text });
  (msg.tool_calls ?? []).forEach((call, index) => {
    // Parallel calls carry a signature on the first call only.
    parts.push(
      functionCallPart(call, currentTurn && index === 0 ? GEMINI_SKIP_THOUGHT_SIGNATURE : undefined)
    );
  });
  return parts;
}

function pushParts(out: GeminiContent[], role: GeminiContent["role"], parts: GeminiPart[]): void {
  if (!parts.length) return;
  const last = out[out.length - 1];
  // Parallel function responses must share one content; consecutive user rows
  // (tool results, then a folded control) become one turn.
  if (last?.role === role && role === "user") {
    last.parts.push(...parts);
    return;
  }
  out.push({ role, parts });
}

export function toGeminiContents(
  messages: ProviderMessage[],
  options: { origin?: string } = {}
): { systemInstruction: GeminiRequest["systemInstruction"]; contents: GeminiContent[] } {
  const sequence = renderStrictLocalMessageSequence(messages);
  const system: string[] = [];
  let index = 0;
  while (index < sequence.length && sequence[index]?.role === "system") {
    const text = messageContentText(sequence[index]!.content);
    if (text) system.push(text);
    index += 1;
  }
  let lastUser = -1;
  sequence.forEach((message, position) => {
    if (message.role === "user") lastUser = position;
  });
  const callNames = new Map<string, string>();
  const contents: GeminiContent[] = [];

  for (; index < sequence.length; index += 1) {
    const msg = sequence[index]!;
    if (msg.role === "assistant") {
      for (const call of msg.tool_calls ?? []) callNames.set(call.id, call.function.name);
      pushParts(contents, "model", assistantParts(msg, options.origin, index > lastUser));
    } else if (msg.role === "tool") {
      const id = msg.tool_call_id ?? "";
      const native = nativeCallId(id);
      pushParts(contents, "user", [
        {
          functionResponse: {
            name: callNames.get(id) ?? msg.name ?? "tool",
            response: { output: messageContentText(msg.content) },
            ...(native ? { id: native } : {})
          }
        }
      ]);
    } else {
      // user rows, and system rows the strict render left mid-history
      pushParts(contents, "user", userParts(msg));
    }
  }

  return {
    systemInstruction: system.length ? { parts: [{ text: system.join("\n\n") }] } : undefined,
    contents
  };
}

export function toGeminiTools(
  tools: ProviderToolDefinition[] | undefined
): GeminiRequest["tools"] | undefined {
  if (!tools?.length) return undefined;
  const functionDeclarations = tools.map((tool) => {
    const parameters = toGeminiParameters(tool.function.parameters);
    return {
      name: tool.function.name,
      ...(tool.function.description ? { description: tool.function.description } : {}),
      ...(parameters ? { parameters } : {})
    };
  });
  return [{ functionDeclarations }];
}
