/**
 * Demoting prior-turn reasoning when the model changes mid-session.
 *
 * `reasoning_content` is a per-family channel, not a portable field. Replaying
 * it verbatim to a different family is silently wrong in both directions:
 *
 * - Local templates (Harmony, Gemma) round-trip reasoning through chat-template
 *   control tokens; a foreign family receives text it cannot place and either
 *   ignores it or echoes it as visible output.
 * - Anthropic's reasoning-extraction classifier reads a replayed
 *   `<thinking>`-wrapped chain as an attempt to duplicate model output and
 *   either refuses or leaks it into the visible answer. Claude models therefore
 *   get prior reasoning as bare prose — no tag, no wrapper.
 *
 * The fix is to demote reasoning into ordinary assistant content, wrapped the
 * way the *target* model's dialect expects, at the moment the family changes.
 * Demotion is sticky for the rest of the session: flipping it back would
 * rewrite the prefix a second time for no gain.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { getDialectDefinition, preferredDialect } from "./dialect-registry.js";

const ANTHROPIC_MODEL_RE = /claude|anthropic/i;

/** Wrap prior reasoning for replay as plain assistant content on `modelId`. */
export function renderDemotedThinking(modelId: string, text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  // Anthropic is the exception: any wrapper trips the reasoning-extraction
  // classifier, so the chain rides as bare prose.
  if (ANTHROPIC_MODEL_RE.test(modelId)) return trimmed;
  return getDialectDefinition(preferredDialect(modelId)).renderThinking(trimmed);
}

/**
 * Key that decides whether stored reasoning is still replayable.
 *
 * Keyed on the *thinking form* the model's dialect writes — how a chain is
 * written and read back — not on the fine-grained family or the tool-call
 * syntax. Qwen3 (Hermes calls) and Qwen3.6 (Qwen-Coder XML calls) differ in
 * how they call tools but share one `<think>` channel; treating that as a
 * channel change would demote — and re-prefill — a whole session for nothing.
 */
export function reasoningFamilyKey(modelId: string): string {
  return ANTHROPIC_MODEL_RE.test(modelId)
    ? "anthropic"
    : getDialectDefinition(preferredDialect(modelId)).renderThinking("·");
}

/**
 * Fold every assistant `reasoning_content` into the message content, rendered
 * for `modelId`. Messages without reasoning are returned untouched (same object
 * identity), so callers can cheaply detect a no-op.
 *
 * Native provider continuation is dropped with it: once the chains ride as
 * prose, replaying signed blocks on a return to the first family would state
 * the same reasoning twice (sticky, like the demotion itself).
 */
export function demoteReasoningInMessages(
  messages: readonly ProviderMessage[],
  modelId: string
): ProviderMessage[] {
  return messages.map((message) => {
    if (message.role !== "assistant") return message;
    if (!message.reasoning_content && !message.continuation) return message;
    const { reasoning_content, continuation: _continuation, ...rest } = message;
    if (!reasoning_content) return rest;
    const demoted = renderDemotedThinking(modelId, reasoning_content);
    if (!demoted) return rest;
    const existing = typeof rest.content === "string" ? rest.content : "";
    if (Array.isArray(rest.content)) {
      // Structured content (images) keeps its parts; the demoted chain rides as
      // a leading text part so ordering matches the original turn.
      return {
        ...rest,
        content: [{ type: "text" as const, text: demoted }, ...rest.content]
      };
    }
    return { ...rest, content: existing ? `${demoted}\n\n${existing}` : demoted };
  });
}
