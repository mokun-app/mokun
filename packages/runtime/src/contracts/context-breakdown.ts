export type ContextPartKind =
  "system" | "tools" | "context" | "conversation" | "toolResults" | "attachments";

export interface ContextBreakdownPart {
  kind: ContextPartKind;
  tokens: number;
  items: ContextBreakdownItem[];
}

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

export interface ContextBreakdown {
  /** Sum of the parts; the scale `scaleContextBreakdown` maps from. */
  totalTokens: number;
  /** Prompt size at which older history is compacted (the turn's context budget); 0 when read outside a turn. */
  compactAtTokens: number;
  parts: ContextBreakdownPart[];
}
