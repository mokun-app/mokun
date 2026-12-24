/**
 * Provider-message sanitization for HistoryManager's request-view render.
 *
 * Two concerns live here, split out of `history-manager.ts`:
 *  - Scrubbing text that leaked a prior turn's raw tool-call transcript into
 *    saved assistant content (models occasionally echo the tool-call syntax
 *    they just emitted back into their own narration).
 *  - Re-shaping the message sequence so every `tool` result directly follows
 *    its owning assistant `tool_calls` message (with any interleaved system
 *    nudges moved just after), and demoting orphaned tool calls/results to
 *    plain system context so no dangling tool_call_id ever reaches the wire.
 */
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { mergeContinuations } from "../../../provider/provider-continuation.js";
import { noticeTraitsOf } from "../../provenance/control-notice-heads.js";
import { isDerivedContextTailBlock, unwrapTailControlBody } from "../tail-volatility.js";
import { wrapControlInjection } from "../../provenance/control-injection.js";

/** Provider-neutral model-facing control before the active adapter renders it. */
export interface ProviderControlBlock {
  kind: "control";
  content: string;
  source: "submit-context" | "run-control";
  /** Submit evidence may be user-provided and must not be promoted to system authority. */
  role?: "system" | "user";
}

/** Default Chat Completions representation; strict adapters may relocate it. */
export function renderProviderControlBlock(control: ProviderControlBlock): ProviderMessage {
  return { role: control.role ?? "system", content: control.content };
}

const LEAKED_TOOL_CALL_MARKER = "[Tool calls made in this assistant turn:]";

function stripLinePrefix(line: string): string {
  return line
    .trim()
    .replace(/^[>\-•*▸\s]+/, "")
    .trim();
}

function isLeakedToolCallLine(line: string): boolean {
  const trimmed = stripLinePrefix(line);
  if (!trimmed) return false;
  if (trimmed.includes(LEAKED_TOOL_CALL_MARKER)) return true;
  return /^(?:shell|workspace|codegraph|mcp|read_artifact|write_artifact|update_artifact|git|web|browser)[a-zA-Z0-9_]*\s*\(/.test(
    trimmed
  );
}

function scrubLeakedToolCallMarkers(text: string): string {
  if (!text.includes(LEAKED_TOOL_CALL_MARKER)) return text;

  const lines = text.split(/\r?\n/);
  const cleaned: string[] = [];
  let skippingToolBlock = false;

  for (const line of lines) {
    if (line.includes(LEAKED_TOOL_CALL_MARKER)) {
      skippingToolBlock = true;
      continue;
    }

    if (skippingToolBlock) {
      if (!line.trim() || isLeakedToolCallLine(line)) {
        continue;
      }
      skippingToolBlock = false;
    }

    cleaned.push(line);
  }

  return cleaned
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Strip previously-leaked tool-call transcript text from one message's content. */
export function scrubMessageContent(message: ProviderMessage): ProviderMessage {
  if (typeof message.content === "string") {
    const content = scrubLeakedToolCallMarkers(message.content);
    if (message.reasoning_content) {
      return {
        ...message,
        content,
        reasoning_content: scrubLeakedToolCallMarkers(message.reasoning_content)
      };
    }
    return { ...message, content };
  }

  if (message.reasoning_content?.includes(LEAKED_TOOL_CALL_MARKER)) {
    return {
      ...message,
      reasoning_content: scrubLeakedToolCallMarkers(message.reasoning_content)
    };
  }

  return message;
}

export function messageContentAsText(content: ProviderMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!content) return "";
  return JSON.stringify(content);
}

function toolResultAsSystem(message: ProviderMessage): ProviderMessage {
  const name = message.name ? ` ${message.name}` : "";
  const callId = message.tool_call_id ? ` (${message.tool_call_id})` : "";
  return {
    role: "system",
    content: `Internal prior tool output${name}${callId} retained for context. Do not quote this marker.\n${messageContentAsText(message.content)}`
  };
}

/** Idempotent: an already wrapped notice is not wrapped twice. */
function controlBlock(content: string): string {
  return wrapControlInjection(content);
}

function mergeMessageContent(
  left: ProviderMessage["content"],
  right: ProviderMessage["content"]
): ProviderMessage["content"] {
  if (typeof left === "string" && typeof right === "string") {
    return [left, right].filter(Boolean).join("\n\n");
  }
  if (Array.isArray(left) && Array.isArray(right)) return [...left, ...right];
  const parts = [left, right].flatMap((content) => {
    if (typeof content === "string")
      return content ? [{ type: "text" as const, text: content }] : [];
    return content ?? [];
  });
  return parts;
}

function mergeConsecutiveRoles(messages: ProviderMessage[]): ProviderMessage[] {
  const merged: ProviderMessage[] = [];
  for (const message of messages) {
    const previous = merged.at(-1);
    if (
      previous &&
      previous.role === message.role &&
      (message.role === "user" || message.role === "assistant") &&
      !previous.tool_calls?.length &&
      !message.tool_calls?.length
    ) {
      const content = mergeMessageContent(previous.content, message.content);
      const continuation = mergeContinuations(previous.continuation, message.continuation);
      merged[merged.length - 1] = {
        ...previous,
        ...(content !== undefined ? { content } : {}),
        ...(previous.reasoning_content || message.reasoning_content
          ? {
              reasoning_content: [previous.reasoning_content, message.reasoning_content]
                .filter(Boolean)
                .join("\n\n")
            }
          : {}),
        ...(continuation ? { continuation } : {})
      };
      continue;
    }
    merged.push(message);
  }
  return merged;
}

function appendStrictLocalControl(messages: ProviderMessage[], content: string): void {
  const wrapped = controlBlock(content);
  const last = messages.at(-1);
  if (last?.role === "user" && !last.tool_calls?.length) {
    const mergedContent = mergeMessageContent(last.content, wrapped);
    messages[messages.length - 1] = {
      ...last,
      ...(mergedContent !== undefined ? { content: mergedContent } : {})
    };
    return;
  }
  messages.push({ role: "user", content: wrapped });
}

function belongsToThisChat(message: ProviderMessage): boolean {
  const body = unwrapTailControlBody(messageContentAsText(message.content));
  return noticeTraitsOf(body)?.perChat === true;
}

const MEMORY_INJECTION_PREFIX = "## Project Knowledge (from persistent memory)";

/**
 * Durable derived-context notices (`addSystemNoticeOnce`: write
 * ledger, project map, bug-report evidence, …) are rendered as wrapped user-turn
 * context wherever they sit, so they never join the trailing system run that is
 * re-served every turn.
 *
 * The rendering depends on the message alone, never on its position. Rendering
 * only while the notice is still trailing would send it as a wrapped user
 * message in request N and as the stored system message in request N+1, so
 * every new notice would rewrite already-served bytes and cost the server a
 * re-prefill from that point. Position-independent rendering keeps request N a
 * byte prefix of request N+1 by construction. Memory injection stays a system
 * message.
 *
 * The system messages a conversation opens with stay as stored, up to the first
 * notice that belongs to this one chat.
 */
export function renderDerivedContextNotices(messages: ProviderMessage[]): ProviderMessage[] {
  let leading = 0;
  while (messages[leading]?.role === "system" && !belongsToThisChat(messages[leading]!)) {
    leading += 1;
  }
  let changed = false;
  const rendered = messages.map((message, index) => {
    if (index < leading || message.role !== "system") return message;
    const raw = messageContentAsText(message.content);
    const body = unwrapTailControlBody(raw);
    if (body.startsWith(MEMORY_INJECTION_PREFIX) || !isDerivedContextTailBlock(body))
      return message;
    changed = true;
    return { role: "user" as const, content: controlBlock(raw) };
  });
  return changed ? rendered : messages;
}

/**
 * Render the existing storage sequence for a template that accepts one
 * leading system message only. Storage remains unchanged; late notices and
 * controls become wrapped user-turn context at a legal boundary.
 */
export function renderStrictLocalMessageSequence(messages: ProviderMessage[]): ProviderMessage[] {
  const sanitized = sanitizeProviderMessageSequence(messages);
  const rendered: ProviderMessage[] = [];
  const leadingSystemParts: string[] = [];
  let index = 0;
  while (index < sanitized.length && sanitized[index]?.role === "system") {
    leadingSystemParts.push(messageContentAsText(sanitized[index]!.content));
    index += 1;
  }
  if (leadingSystemParts.length > 0) {
    rendered.push({ role: "system", content: leadingSystemParts.filter(Boolean).join("\n\n") });
  }

  const pendingControls: string[] = [];
  const flushControls = () => {
    if (pendingControls.length === 0) return;
    appendStrictLocalControl(rendered, pendingControls.join("\n\n"));
    pendingControls.length = 0;
  };

  for (; index < sanitized.length; index += 1) {
    const message = sanitized[index]!;
    if (message.role === "system") {
      pendingControls.push(messageContentAsText(message.content));
      continue;
    }
    // Keep controls after every tool result in a batch. This prevents a
    // synthetic user turn from splitting assistant tool calls from results.
    if (pendingControls.length > 0 && message.role !== "tool") flushControls();
    rendered.push(message);
  }
  flushControls();
  return mergeConsecutiveRoles(rendered);
}

/**
 * Re-shapes a message sequence so tool results directly follow their owning
 * assistant `tool_calls` message and no dangling `tool_call_id` ever reaches
 * the provider — demoting orphaned tool calls/results to system context.
 */
export function sanitizeProviderMessageSequence(messages: ProviderMessage[]): ProviderMessage[] {
  const sanitized: ProviderMessage[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i]!;

    if (message.role === "tool") {
      sanitized.push(toolResultAsSystem(message));
      continue;
    }

    if (message.role !== "assistant" || !message.tool_calls?.length) {
      sanitized.push(message);
      continue;
    }

    const expectedIds = new Set(message.tool_calls.map((call) => call.id));
    const matchedIds = new Set<string>();
    const toolResults: ProviderMessage[] = [];
    const interleavedMessages: ProviderMessage[] = [];
    let j = i + 1;
    // Collect this turn's tool results even when system nudges are interleaved
    // between them — mixed regular+spawn turns add a system message (task nudge,
    // post-effect, sub-agent conflict warning) between the regular and spawn
    // tool results. A naive contiguous scan would stop at the first system
    // message, miscount the results, and flatten the whole structured turn.
    // Results are re-emitted contiguously right after the assistant message so
    // providers that require tool results to directly follow their tool_calls
    // stay satisfied; interleaved system messages move just after the results.
    while (j < messages.length) {
      const next = messages[j]!;
      if (next.role === "tool") {
        const id = next.tool_call_id;
        if (id && expectedIds.has(id) && !matchedIds.has(id)) {
          matchedIds.add(id);
          toolResults.push(next);
          j += 1;
          continue;
        }
        // A tool result that isn't part of this turn signals a new turn — stop.
        break;
      }
      if (next.role === "system") {
        interleavedMessages.push(next);
        j += 1;
        continue;
      }
      // assistant / user message — turn boundary.
      break;
    }

    if (matchedIds.size === expectedIds.size) {
      sanitized.push(message, ...toolResults, ...interleavedMessages);
    } else {
      const content = messageContentAsText(message.content).trim();
      const { tool_calls: _toolCalls, ...assistantWithoutToolCalls } = message;
      if (content.length > 0) {
        sanitized.push({ ...assistantWithoutToolCalls, content });
      }
      for (const toolMessage of toolResults) {
        sanitized.push(toolResultAsSystem(toolMessage));
      }
      sanitized.push(...interleavedMessages);
    }

    i = j - 1;
  }

  return sanitized;
}
