/**
 * History-backed Qwen no-think anchor.
 *
 * LM Studio / some stacks ignore `enable_thinking:false` for Qwen3.x. The
 * workaround is a closed empty `<think>` assistant prefix. That
 * prefix must live in durable history — not as a request-only tail — so the
 * byte sequence before generation stays stable across tool-loop rebuilds.
 */
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  buildNoThinkPrefillMessage,
  QWEN_NO_THINK_ANCHOR_CONTENT
} from "../../models/open-model-family-policy.js";

export { QWEN_NO_THINK_ANCHOR_CONTENT };

export function isNoThinkAnchorMessage(message: ProviderMessage | undefined): boolean {
  if (!message || message.role !== "assistant") return false;
  if (message.tool_calls && message.tool_calls.length > 0) return false;
  if (message.reasoning_content && String(message.reasoning_content).trim().length > 0) {
    return false;
  }
  return typeof message.content === "string" && message.content === QWEN_NO_THINK_ANCHOR_CONTENT;
}

export function shouldUseNoThinkAnchor(args: {
  modelId: string;
  enableThinking: boolean;
  structuredToolMode: boolean;
}): boolean {
  if (args.enableThinking || args.structuredToolMode) return false;
  return (
    buildNoThinkPrefillMessage({
      modelId: args.modelId,
      enableThinking: false
    }) !== undefined
  );
}

export function needsNoThinkAnchorAfter(message: ProviderMessage | undefined): boolean {
  if (!message) return false;
  return message.role === "user" || message.role === "tool";
}

export function buildNoThinkAnchorMessage(): ProviderMessage {
  return { role: "assistant", content: QWEN_NO_THINK_ANCHOR_CONTENT };
}
