/** The closed sets a client words (`contracts/context-breakdown.json`), in the order parts are sent. */
export const CONTEXT_PART_KINDS = [
  "system",
  "tools",
  "context",
  "conversation",
  "toolResults",
  "attachments"
] as const;

export type ContextPartKind = (typeof CONTEXT_PART_KINDS)[number];

export const CONTEXT_ITEM_KEYS = [
  "rules",
  "project",
  "builtin",
  "memory",
  "skills",
  "sessionContext",
  "notices",
  "user",
  "assistant",
  "toolCalls",
  "reasoning",
  "summary",
  "otherTools",
  "images"
] as const;

/** Keys that carry a name after the prefix: an MCP server, a tool. */
export const CONTEXT_ITEM_KEY_PREFIXES = ["mcp:", "tool:"] as const;

export type ContextItemKey =
  (typeof CONTEXT_ITEM_KEYS)[number] | `${(typeof CONTEXT_ITEM_KEY_PREFIXES)[number]}${string}`;

export interface ContextBreakdownPart {
  kind: ContextPartKind;
  tokens: number;
  items: ContextBreakdownItem[];
}

/**
 * One line inside a part: `rules`, `project` (system); `builtin`,
 * `mcp:<server>` (tools); `memory`, `skills`, `sessionContext`, `notices`
 * (context); `user`, `assistant`, `toolCalls`, `reasoning`, `summary`
 * (conversation); `tool:<name>`, `otherTools` (tool results); `images`.
 */
export interface ContextBreakdownItem {
  key: ContextItemKey;
  tokens: number;
  /** Tools offered, calls made, skill bodies, images or, for `otherTools`, tool names folded in. */
  count?: number;
}

export interface ContextBreakdown {
  /** Sum of the parts; the scale `scaleContextBreakdown` maps from. */
  totalTokens: number;
  /** Prompt size at which older history is compacted (the turn's context budget); 0 when read outside a turn. */
  compactAtTokens: number;
  parts: ContextBreakdownPart[];
}
