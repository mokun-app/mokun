/**
 * What the served request is made of, in tokens per user-facing part: the
 * composer's context popover shows it. It is read off the request the turn
 * sends, after assembly, and never changes a byte of it.
 *
 * Parts are counted with the same tokenizer as the prompt budget, so their sum
 * is an estimate; `scaleContextBreakdown` maps it onto the prompt size the
 * provider reports, so the parts add up to the number the header shows.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../provider/openai-compatible-gateway.js";
import { mcpToolServerId } from "../tools/mcp-tool-policy.js";
import { countTokensMemo } from "../utils/tokenizer.js";
import { skillBodiesIn } from "../skills/skill-history.js";
import { serializeToolSpecs } from "../tools/wire-tool-specs.js";
import { harnessOwnedPromptText } from "./prompts/system-prompts.js";
import {
  IMAGE_BLOCK_TOKEN_ESTIMATE,
  estimateMessageTokens,
  splitContentForEstimation
} from "./orchestrator/provider-payload-policy.js";
import { CONTEXT_BRIDGE_HEADER } from "./orchestrator/history/history-manager-types.js";
import { isControlInjectionWrapped } from "../utils/control-injection.js";

/** Where a harness notice in history came from, when its writer said so. */
export type HistoryNoticeOrigin = "memory" | "session_context";

export type ContextPartKind =
  "system" | "tools" | "context" | "conversation" | "toolResults" | "attachments";

/**
 * One line inside a part. Fixed keys: `rules`, `project` (system); `builtin`,
 * `mcp:<server>` (tools); `memory`, `skills`, `sessionContext`, `notices`
 * (context); `user`, `assistant`, `toolCalls`, `reasoning`, `summary`
 * (conversation); `tool:<name>`, `otherTools` (tool results); `images`.
 */
export interface ContextBreakdownItem {
  key: string;
  tokens: number;
  /** Tools offered, calls made, skill bodies, images or, for `otherTools`, tool names folded in. */
  count?: number;
}

export interface ContextBreakdownPart {
  kind: ContextPartKind;
  tokens: number;
  items: ContextBreakdownItem[];
}

export interface ContextBreakdown {
  /** Sum of the parts; the scale `scaleContextBreakdown` maps from. */
  totalTokens: number;
  /** Prompt size at which older history is compacted (the turn's context budget); 0 when read outside a turn. */
  compactAtTokens: number;
  parts: ContextBreakdownPart[];
}

const PART_ORDER: readonly ContextPartKind[] = [
  "system",
  "tools",
  "context",
  "conversation",
  "toolResults",
  "attachments"
];

/**
 * Tool-result lines shown by name; the rest fold into `otherTools`.
 * @provenance design — a popover row, not a report: four names plus "N more".
 */
const NAMED_TOOL_RESULTS = 4;

const LOAD_SKILL_TOOL = "load_skill";

type Tally = Map<ContextPartKind, Map<string, { tokens: number; count: number }>>;

function add(tally: Tally, kind: ContextPartKind, key: string, tokens: number, count = 0): void {
  if (tokens <= 0 && count <= 0) return;
  let items = tally.get(kind);
  if (!items) tally.set(kind, (items = new Map<string, { tokens: number; count: number }>()));
  const item = items.get(key) ?? { tokens: 0, count: 0 };
  item.tokens += Math.max(0, tokens);
  item.count += count;
  items.set(key, item);
}

function textOf(content: ProviderMessage["content"]): string {
  return splitContentForEstimation(content).text;
}

function tallySystemPrompt(tally: Tally, message: ProviderMessage): void {
  const total = estimateMessageTokens(message);
  const owned = harnessOwnedPromptText(textOf(message.content));
  const rules = owned ? Math.min(total, countTokensMemo(owned)) : total;
  add(tally, "system", "rules", rules);
  add(tally, "system", "project", total - rules);
}

function tallyToolSpecs(tally: Tally, toolSpecs: readonly ProviderToolDefinition[]): void {
  for (const spec of toolSpecs) {
    const tokens = countTokensMemo(serializeToolSpecs([spec]));
    const server = spec.function.name.startsWith("mcp_")
      ? mcpToolServerId({ name: spec.function.name })
      : null;
    add(tally, "tools", server ? `mcp:${server}` : "builtin", tokens, 1);
  }
}

function tallyHistorySystem(
  tally: Tally,
  message: ProviderMessage,
  noticeOrigin: (content: string) => HistoryNoticeOrigin | undefined
): void {
  const tokens = estimateMessageTokens(message);
  const text = textOf(message.content);
  const bodies = skillBodiesIn(message.content).length;
  if (bodies > 0) return add(tally, "context", "skills", tokens, bodies);
  if (text.includes(CONTEXT_BRIDGE_HEADER)) return add(tally, "conversation", "summary", tokens);
  const origin = typeof message.content === "string" ? noticeOrigin(message.content) : undefined;
  if (origin === "memory") return add(tally, "context", "memory", tokens);
  if (origin === "session_context") return add(tally, "context", "sessionContext", tokens);
  add(tally, "context", "notices", tokens);
}

/** Image blocks go to attachments at the flat charge the budget uses; the rest stays with `key`. */
function tallyWithImages(
  tally: Tally,
  message: ProviderMessage,
  kind: ContextPartKind,
  key: string,
  count = 0
): void {
  const { imageBlocks } = splitContentForEstimation(message.content);
  const images = imageBlocks * IMAGE_BLOCK_TOKEN_ESTIMATE;
  add(tally, "attachments", "images", images, imageBlocks);
  add(tally, kind, key, estimateMessageTokens(message) - images, count);
}

function tallyAssistant(tally: Tally, message: ProviderMessage): void {
  const total = estimateMessageTokens(message);
  const reasoning = message.reasoning_content ? countTokensMemo(message.reasoning_content) : 0;
  const calls = message.tool_calls?.length
    ? countTokensMemo(JSON.stringify(message.tool_calls))
    : 0;
  add(tally, "conversation", "reasoning", Math.min(reasoning, total));
  add(
    tally,
    "conversation",
    "toolCalls",
    Math.min(calls, total - reasoning),
    message.tool_calls?.length ?? 0
  );
  add(tally, "conversation", "assistant", total - reasoning - calls);
}

function tallyToolResult(tally: Tally, message: ProviderMessage, toolName: string): void {
  if (toolName === LOAD_SKILL_TOOL && skillBodiesIn(message.content).length > 0) {
    add(tally, "context", "skills", estimateMessageTokens(message), 1);
    return;
  }
  tallyWithImages(tally, message, "toolResults", `tool:${toolName}`, 1);
}

/**
 * A harness notice served in the user role (`renderDerivedContextNotices`): its whole
 * body is the wrapped notice as stored, so it is the harness speaking, not the user.
 */
function isRenderedNotice(message: ProviderMessage): boolean {
  return (
    message.role === "user" &&
    typeof message.content === "string" &&
    isControlInjectionWrapped(message.content)
  );
}

function tallyHistory(
  tally: Tally,
  messages: readonly ProviderMessage[],
  noticeOrigin: (content: string) => HistoryNoticeOrigin | undefined
): void {
  const callNames = new Map<string, string>();
  messages.forEach((message, index) => {
    if (index === 0 && message.role === "system") return tallySystemPrompt(tally, message);
    if (message.role === "system" || isRenderedNotice(message)) {
      return tallyHistorySystem(tally, message, noticeOrigin);
    }
    if (message.role === "user") return tallyWithImages(tally, message, "conversation", "user", 1);
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) callNames.set(call.id, call.function.name);
      return tallyAssistant(tally, message);
    }
    const name = (message.tool_call_id && callNames.get(message.tool_call_id)) || message.name;
    tallyToolResult(tally, message, name || "tool");
  });
}

/** Named tool results by size; the tail folds into one `otherTools` line counting the names it holds. */
function foldToolResults(items: ContextBreakdownItem[]): ContextBreakdownItem[] {
  if (items.length <= NAMED_TOOL_RESULTS + 1) return items;
  const rest = items.slice(NAMED_TOOL_RESULTS);
  return [
    ...items.slice(0, NAMED_TOOL_RESULTS),
    {
      key: "otherTools",
      tokens: rest.reduce((sum, item) => sum + item.tokens, 0),
      count: rest.length
    }
  ];
}

function partsOf(tally: Tally): ContextBreakdownPart[] {
  const parts: ContextBreakdownPart[] = [];
  for (const kind of PART_ORDER) {
    const entries = [...(tally.get(kind)?.entries() ?? [])];
    const sorted: ContextBreakdownItem[] = entries
      .map(([key, value]) => ({
        key,
        tokens: Math.round(value.tokens),
        ...(value.count > 0 ? { count: value.count } : {})
      }))
      .filter((item) => item.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens);
    const items = kind === "toolResults" ? foldToolResults(sorted) : sorted;
    const tokens = items.reduce((sum, item) => sum + item.tokens, 0);
    if (tokens > 0) parts.push({ kind, tokens, items });
  }
  return parts;
}

export function buildContextBreakdown(input: {
  /** The request as served this turn (system prompt first). */
  messages: readonly ProviderMessage[];
  toolSpecs: readonly ProviderToolDefinition[] | undefined;
  compactAtTokens: number;
  noticeOrigin?: (content: string) => HistoryNoticeOrigin | undefined;
}): ContextBreakdown {
  const tally: Tally = new Map();
  tallyToolSpecs(tally, input.toolSpecs ?? []);
  tallyHistory(tally, input.messages, input.noticeOrigin ?? (() => undefined));
  const parts = partsOf(tally);
  return {
    totalTokens: parts.reduce((sum, part) => sum + part.tokens, 0),
    compactAtTokens: Math.max(0, Math.round(input.compactAtTokens)),
    parts
  };
}

/**
 * The breakdown in the units of the reported prompt size: every line scaled by
 * one factor, each part the sum of its lines. Unchanged when either size is unknown.
 */
export function scaleContextBreakdown(
  breakdown: ContextBreakdown | undefined,
  promptTokens: number
): ContextBreakdown | undefined {
  if (!breakdown) return undefined;
  if (!(breakdown.totalTokens > 0) || !(promptTokens > 0)) return breakdown;
  const factor = promptTokens / breakdown.totalTokens;
  const parts = breakdown.parts.map((part) => {
    const items = part.items.map((item) => ({ ...item, tokens: Math.round(item.tokens * factor) }));
    return { ...part, items, tokens: items.reduce((sum, item) => sum + item.tokens, 0) };
  });
  return {
    ...breakdown,
    totalTokens: parts.reduce((sum, part) => sum + part.tokens, 0),
    parts
  };
}
