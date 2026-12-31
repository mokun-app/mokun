/**
 * Anthropic Messages content wire — ProviderMessage ⇄ Anthropic blocks.
 *
 * Renders the request side of the lossless round trip of an assistant turn:
 * the turn's native layout (thinking with signature, redacted_thinking, text,
 * tool_use order), recorded as a `provider-continuation` by
 * `anthropic-response-wire.ts`, goes back unchanged to the same endpoint +
 * model. Anthropic requires thinking blocks within a
 * tool-use turn and binds each block to the byte-identical prefix before it
 * (platform.claude.com/docs/en/build-with-claude/preserved-thinking), so the
 * render is also append-only for system rows: a mid-history system row is a
 * `role: "system"` message where the model accepts one, and is folded into the
 * user turn otherwise — never merged into the top-level `system`, which would
 * rewrite the start of the prefix every time a harness notice lands.
 */

import {
  messageContentText,
  type ProviderMessage,
  type ProviderSystemPlacement,
  type ProviderToolCall,
  type ProviderToolDefinition
} from "./openai-provider-types.js";
import type { AnthropicThinkingBody } from "./anthropic-thinking-wire.js";
import {
  renderStrictLocalMessageSequence,
  sanitizeProviderMessageSequence
} from "./history-message-sanitizer.js";
import { replayableContinuationItems, type ContinuationItem } from "./provider-continuation.js";
import { wrapControlInjection } from "../utils/control-injection.js";
import { parseDataUrl } from "./data-url.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";

/** Anthropic prompt-cache breakpoint marker (GA — no beta header needed). */
type CacheControl = { type: "ephemeral" };
export type AnthropicContentText = { type: "text"; text: string; cache_control?: CacheControl };
export type AnthropicContentImage = {
  type: "image";
  source:
    | { type: "base64"; media_type: string; data: string }
    | { type: "url"; url: string }
    | { type: "file"; file_id: string };
  cache_control?: CacheControl;
};
type AnthropicContentToolUse = {
  type: "tool_use";
  id: string;
  name: string;
  input: unknown;
  cache_control?: CacheControl;
};
type AnthropicContentToolResult = {
  type: "tool_result";
  tool_use_id: string;
  content: string | AnthropicContentText[];
  cache_control?: CacheControl;
};
type AnthropicContentThinking = {
  type: "thinking" | "redacted_thinking";
  thinking?: string;
  signature?: string;
  data?: string;
};
export type AnthropicContent =
  | AnthropicContentText
  | AnthropicContentImage
  | AnthropicContentToolUse
  | AnthropicContentToolResult
  | AnthropicContentThinking;

type AnthropicCacheableContent = Exclude<AnthropicContent, AnthropicContentThinking>;

function isAnthropicCacheableContent(block: AnthropicContent): block is AnthropicCacheableContent {
  return block.type !== "thinking" && block.type !== "redacted_thinking";
}

export interface AnthropicMessage {
  role: "user" | "assistant" | "system";
  content: string | AnthropicContent[];
}

export interface AnthropicTool {
  name: string;
  description?: string;
  input_schema: { type: "object"; properties?: Record<string, unknown>; required?: string[] };
  cache_control?: CacheControl;
}

type AnthropicSystemBlock = { type: "text"; text: string; cache_control?: CacheControl };

export interface AnthropicRequest {
  model: string;
  max_tokens: number;
  system?: string | AnthropicSystemBlock[];
  messages: AnthropicMessage[];
  tools?: AnthropicTool[];
  tool_choice?: { type: "auto" | "none" | "any" };
  stream?: boolean;
  temperature?: number;
  thinking?: AnthropicThinkingBody["thinking"];
  output_config?: { effort: "low" | "high" | "max" };
}

// ── Request rendering ─────────────────────────────────────────────────────────

function parseToolInput(call: ProviderToolCall): unknown {
  try {
    return JSON.parse(call.function.arguments || "{}");
  } catch (error) {
    noteSuppressedError("anthropic-content-wire.parseToolInput", error, "probe");
    return {};
  }
}

function toolUseBlock(call: ProviderToolCall): AnthropicContentToolUse {
  return { type: "tool_use", id: call.id, name: call.function.name, input: parseToolInput(call) };
}

/** Replay the native layout, pairing tool_use refs with the executed calls. */
function replayAssistantLayout(
  layout: readonly ContinuationItem[],
  toolCalls: readonly ProviderToolCall[]
): AnthropicContent[] {
  const pending = new Map(toolCalls.map((call) => [call.id, call] as const));
  const content: AnthropicContent[] = [];
  for (const item of layout) {
    if (item.type === "tool_use") {
      const call = pending.get(String(item.id));
      if (!call) continue;
      pending.delete(call.id);
      content.push(toolUseBlock(call));
      continue;
    }
    content.push({ ...item } as AnthropicContent);
  }
  for (const call of pending.values()) content.push(toolUseBlock(call));
  return content;
}

function assistantContent(msg: ProviderMessage, origin: string | undefined): AnthropicContent[] {
  const layout = origin
    ? replayableContinuationItems(msg, "anthropic-messages", origin)
    : undefined;
  if (layout) return replayAssistantLayout(layout, msg.tool_calls ?? []);
  const content: AnthropicContent[] = [];
  const text = typeof msg.content === "string" ? msg.content : null;
  if (text) content.push({ type: "text", text });
  for (const call of msg.tool_calls ?? []) content.push(toolUseBlock(call));
  return content;
}

/** A data URL becomes a base64 source; any other URL stays a URL source. */
function imageSource(url: string): AnthropicContentImage["source"] {
  const parsed = parseDataUrl(url);
  return parsed
    ? { type: "base64", media_type: parsed.mediaType, data: parsed.base64 }
    : { type: "url", url };
}

function userContent(msg: ProviderMessage): string | AnthropicContent[] {
  if (typeof msg.content === "string") return msg.content;
  if (!Array.isArray(msg.content)) return "";
  const blocks: AnthropicContent[] = [];
  for (const part of msg.content) {
    if (part.type === "text") blocks.push({ type: "text", text: part.text });
    else if (part.type === "image_url") {
      blocks.push({ type: "image", source: imageSource(part.image_url.url) });
    }
  }
  return blocks;
}

function asBlocks(content: string | AnthropicContent[]): AnthropicContent[] {
  if (Array.isArray(content)) return content;
  return content ? [{ type: "text", text: content }] : [];
}

/**
 * Consecutive user rows (tool results, then a folded control) become one user
 * turn — Anthropic would combine them anyway; doing it here keeps the bytes we
 * reason about identical to what the model reads.
 */
function pushUserBlocks(out: AnthropicMessage[], blocks: AnthropicContent[]): void {
  if (!blocks.length) return;
  const last = out[out.length - 1];
  if (last?.role === "user") {
    last.content = [...asBlocks(last.content), ...blocks];
    return;
  }
  out.push({ role: "user", content: blocks });
}

/** Closes a request that would otherwise end on the model's own turn. */
const CONTINUE_AFTER_OWN_TURN = wrapControlInjection("Continue from your previous message.");

export function toAnthropicMessages(
  messages: ProviderMessage[],
  options: {
    origin?: string;
    systemPlacement?: ProviderSystemPlacement;
    /** False: the model 400s on a trailing assistant message, so one user turn follows it. */
    acceptsAssistantPrefill?: boolean;
  } = {}
): { system: string | undefined; messages: AnthropicMessage[] } {
  const interleaved = options.systemPlacement === "leading_or_interleaved";
  const sequence = interleaved
    ? sanitizeProviderMessageSequence(messages)
    : renderStrictLocalMessageSequence(messages);
  const leading: string[] = [];
  let index = 0;
  while (index < sequence.length && sequence[index]?.role === "system") {
    const text = messageContentText(sequence[index]!.content);
    if (text) leading.push(text);
    index += 1;
  }
  const out: AnthropicMessage[] = [];

  for (; index < sequence.length; index += 1) {
    const msg = sequence[index]!;
    if (msg.role === "system") {
      const text = messageContentText(msg.content);
      if (text) out.push({ role: "system", content: text });
      continue;
    }
    if (msg.role === "user") {
      const content = userContent(msg);
      if (typeof content === "string" && out[out.length - 1]?.role !== "user") {
        out.push({ role: "user", content });
      } else {
        pushUserBlocks(out, asBlocks(content));
      }
      continue;
    }
    if (msg.role === "assistant") {
      const content = assistantContent(msg, options.origin);
      if (!content.length) continue;
      out.push({
        role: "assistant",
        content: content.length === 1 && content[0]?.type === "text" ? content[0].text : content
      });
      continue;
    }
    if (msg.role === "tool") {
      pushUserBlocks(out, [
        {
          type: "tool_result",
          tool_use_id: msg.tool_call_id ?? "",
          content: typeof msg.content === "string" ? msg.content : messageContentText(msg.content)
        }
      ]);
    }
  }

  if (options.acceptsAssistantPrefill === false && out.at(-1)?.role === "assistant") {
    out.push({ role: "user", content: CONTINUE_AFTER_OWN_TURN });
    logRuntimeEvent(
      "provider",
      "anthropic request ended on an assistant turn; closed with a user turn"
    );
  }

  return { system: leading.length ? leading.join("\n\n") : undefined, messages: out };
}

/**
 * Anthropic prompt caching — the provider-specific dialect of the same
 * KV/prefix-stability goal llama.cpp gets from `cache_prompt`. Anthropic caches
 * NOTHING unless explicit `cache_control` breakpoints mark where the stable
 * prefix ends. Four breakpoints (Anthropic's maximum):
 *  - the tool schemas and the system prompt;
 *  - the newest message — writes the whole history for the next turn;
 *  - the message just before the newest assistant turn — exactly where the
 *    previous request put its newest breakpoint, so it cache-READS that prefix
 *    however many blocks the last turn added. A lookback from the newest
 *    breakpoint alone covers only ~20 blocks, and one turn of parallel tool
 *    calls (tool_use + tool_result per call) can add more than that.
 * The placement is a function of the history alone, so the same history yields
 * the same breakpoints next turn except the newest. Moving a breakpoint never
 * invalidates preserved thinking.
 */
export function applyPromptCaching(body: AnthropicRequest): void {
  if (typeof body.system === "string" && body.system.length > 0) {
    body.system = [{ type: "text", text: body.system, cache_control: { type: "ephemeral" } }];
  }

  if (body.tools && body.tools.length > 0) {
    body.tools[body.tools.length - 1]!.cache_control = { type: "ephemeral" };
  }

  const messages = body.messages;
  const newest = messages.length - 1;
  if (newest < 0) return;
  markCacheBreakpoint(messages[newest]!);
  let lastAssistant = -1;
  for (let i = newest; i >= 0; i--) {
    if (messages[i]?.role === "assistant") {
      lastAssistant = i;
      break;
    }
  }
  const previousEnd = lastAssistant - 1;
  if (previousEnd >= 0 && previousEnd !== newest) markCacheBreakpoint(messages[previousEnd]!);
}

/** Mark the message's last block that accepts a breakpoint (never thinking). */
function markCacheBreakpoint(message: AnthropicMessage): void {
  if (typeof message.content === "string") {
    message.content = [
      { type: "text", text: message.content, cache_control: { type: "ephemeral" } }
    ];
    return;
  }
  for (let i = message.content.length - 1; i >= 0; i--) {
    const block = message.content[i];
    if (!block || !isAnthropicCacheableContent(block)) continue;
    block.cache_control = { type: "ephemeral" };
    return;
  }
}

export function toAnthropicTools(tools?: ProviderToolDefinition[]): AnthropicTool[] | undefined {
  if (!tools?.length) return undefined;
  return tools.map((t) => {
    const tool: AnthropicTool = {
      name: t.function.name,
      input_schema: {
        type: "object",
        ...(t.function.parameters ?? {})
      }
    };
    if (t.function.description) tool.description = t.function.description;
    return tool;
  });
}
