import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { splitChannelMarkupContent } from "../formatters/channel-markup.js";
import { normalizeForeignThinkingMarkup } from "../dialect/foreign-markup.js";
import { maskQuotedMarkup, outsideQuotes } from "../dialect/quoted-markup.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";

/**
 * Minimum visible assistant text to treat as a deliverable final answer, in
 * Latin-character equivalents (`latinEquivalentLength`): 200 Latin letters,
 * about 67 Chinese / Japanese characters carry the same answer.
 */
export const MIN_SUBSTANTIAL_FINAL_ANSWER_CHARS = 200;

export interface ThinkingContentParts {
  visibleContent: string;
  reasoningContent: string;
  hadThinkingMarkup: boolean;
}

function stripLeadingThinkingOpenTag(text: string): string {
  return text.replace(/^\s*<think(?:ing)?\b[^>]*>/i, "");
}

function stripThinkingTags(text: string): string {
  return text.replace(/<\/?think(?:ing)?\b[^>]*>/gi, "");
}

function stripHarmonyTokens(text: string): string {
  return text
    .replace(/<\|start\|>assistant/g, "")
    .replace(/<\|channel\|>(?:analysis|commentary|final)/g, "")
    .replace(/<\|(?:message|end)\|>/g, "")
    .trim();
}

function splitHarmonyContent(content: string): ThinkingContentParts | undefined {
  const finalMarker = "<|channel|>final<|message|>";
  const analysisMarker = "<|channel|>analysis<|message|>";
  const finalIndex = content.lastIndexOf(finalMarker);
  if (finalIndex >= 0) {
    return {
      visibleContent: stripHarmonyTokens(content.slice(finalIndex + finalMarker.length)),
      reasoningContent: stripHarmonyTokens(content.slice(0, finalIndex)),
      hadThinkingMarkup: true
    };
  }

  const analysisIndex = content.lastIndexOf(analysisMarker);
  if (analysisIndex >= 0) {
    return {
      visibleContent: "",
      reasoningContent: stripHarmonyTokens(content.slice(analysisIndex + analysisMarker.length)),
      hadThinkingMarkup: true
    };
  }

  return undefined;
}

/** Where the last reasoning closer outside quoted code sits; a leading block's own first one counts too. */
function findCloser(content: string): { index: number; length: number } | undefined {
  const opener = /^\s*<think(?:ing)?\b[^>]*>/i.exec(content);
  let from = 0;
  let found: { index: number; length: number } | undefined;
  if (opener) {
    // The block's text is not the answer's markdown: a fence it leaves open must not hide its closer.
    const inside = maskQuotedMarkup(content.slice(opener[0].length), { openFenceQuotes: false });
    const first = /<\/think(?:ing)?>/i.exec(inside.text);
    if (!first) return undefined;
    found = { index: opener[0].length + first.index, length: first[0].length };
    from = found.index + found.length;
  }
  // The text after it is read on its own, so a fence opened in the block pairs with nothing here.
  const after = maskQuotedMarkup(content.slice(from)).text;
  const last = [...after.matchAll(/<\/think(?:ing)?>/gi)].at(-1);
  return last ? { index: from + last.index, length: last[0].length } : found;
}

export function splitThinkingContent(rawContent: string): ThinkingContentParts {
  // `<seed:think>`, `<think:opensource>`, `<mm:think>`, `[THINK]` → `<think>`.
  const content = outsideQuotes(rawContent, normalizeForeignThinkingMarkup);
  // A tag or channel token quoted in code is part of the answer.
  const quoted = maskQuotedMarkup(content);
  const harmonyParts = splitHarmonyContent(quoted.text);
  if (harmonyParts) {
    return {
      ...harmonyParts,
      visibleContent: quoted.restore(harmonyParts.visibleContent),
      reasoningContent: quoted.restore(harmonyParts.reasoningContent)
    };
  }
  const channelParts = splitChannelMarkupContent(content);
  if (channelParts) {
    return {
      visibleContent: channelParts.visibleContent,
      reasoningContent: channelParts.reasoningContent,
      hadThinkingMarkup: true
    };
  }

  const closer = findCloser(content);
  if (closer) {
    const reasoningContent = stripLeadingThinkingOpenTag(content.slice(0, closer.index)).trim();
    const visibleContent = outsideQuotes(
      content.slice(closer.index + closer.length),
      stripThinkingTags
    ).trim();
    return {
      visibleContent,
      reasoningContent,
      hadThinkingMarkup: true
    };
  }

  const openMatch = quoted.text.match(/<think(?:ing)?\b[^>]*>/i);
  if (openMatch?.index !== undefined) {
    const visibleContent = content.slice(0, openMatch.index).trim();
    const reasoningContent = outsideQuotes(
      content.slice(openMatch.index),
      stripThinkingTags
    ).trim();
    return {
      visibleContent,
      reasoningContent,
      hadThinkingMarkup: true
    };
  }

  return {
    visibleContent: content,
    reasoningContent: "",
    hadThinkingMarkup: false
  };
}

export function mergeReasoningContent(...parts: Array<string | undefined>): string | undefined {
  const merged = parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join("\n\n");
  return merged.length > 0 ? merged : undefined;
}

export function isThinkingOnlyTurn(content: string, reasoningContent?: string): boolean {
  const split = splitThinkingContent(content);
  const mergedReasoning = mergeReasoningContent(reasoningContent, split.reasoningContent);
  return split.visibleContent.trim().length === 0 && (mergedReasoning ?? "").trim().length > 0;
}

export function isSubstantialAssistantAnswer(text: string): boolean {
  const trimmed = text.trim();
  if (latinEquivalentLength(trimmed) < MIN_SUBSTANTIAL_FINAL_ANSWER_CHARS) return false;
  if (trimmed.startsWith("Maximum turn limit reached")) return false;
  return true;
}

/**
 * Returns the most recent substantial assistant answer after the last user
 * message — lets the run stop gracefully when follow-up turns go blank.
 */
export function findRecentSubstantialAssistantAnswer(
  messages: ProviderMessage[]
): string | undefined {
  let lastUserIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      lastUserIndex = i;
      break;
    }
  }

  const searchFrom = lastUserIndex >= 0 ? lastUserIndex + 1 : 0;
  for (let i = messages.length - 1; i >= searchFrom; i--) {
    const message = messages[i];
    if (!message || message.role !== "assistant") continue;
    if ("tool_calls" in message && message.tool_calls && message.tool_calls.length > 0) {
      continue;
    }
    const text = messageContentText(message.content);
    if (isSubstantialAssistantAnswer(text)) return text;
  }

  return undefined;
} /** Prefer a committed history answer; fall back to accumulated run output. */
export function resolveGracefulStopAnswer(
  messages: ProviderMessage[],
  totalOutput: string
): string | undefined {
  const fromHistory = findRecentSubstantialAssistantAnswer(messages);
  if (fromHistory) return fromHistory;
  const trimmedOutput = totalOutput.trim();
  return isSubstantialAssistantAnswer(trimmedOutput) ? trimmedOutput : undefined;
}

/**
 * When a code-mode run lands writes but the model emits no visible final
 * answer, still return a minimal user-facing line (eval transcripts + GUI).
 */
export function synthesizeWriteOnlyCompletionAnswer(
  modifiedPaths: Iterable<string>
): string | undefined {
  const files = [...modifiedPaths].map((path) => path.trim()).filter(Boolean);
  if (files.length === 0) return undefined;
  const preview = files.slice(0, 6).join(", ");
  const extra = files.length > 6 ? ` (+${files.length - 6} more)` : "";
  return `Done — updated ${preview}${extra}.`;
}

export function resolveFinalDeliverText(
  trimmed: string,
  modifiedPaths: Iterable<string>,
  responseMode: string
): string {
  if (trimmed.length > 0) return trimmed;
  if (responseMode !== "code") return trimmed;
  return synthesizeWriteOnlyCompletionAnswer(modifiedPaths) ?? trimmed;
}

/** Last-resort execute() return when totalOutput stayed empty after a write run. */
export function resolveExecuteReturnAnswer(options: {
  totalOutput: string;
  filesModifiedThisSession: Iterable<string>;
  responseMode: string;
}): string {
  const trimmed = options.totalOutput.trim();
  if (trimmed.length > 0) return trimmed;
  if (options.responseMode !== "code") return trimmed;
  return synthesizeWriteOnlyCompletionAnswer(options.filesModifiedThisSession) ?? trimmed;
}
