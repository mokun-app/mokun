/**
 * Airlock types — input validation, outcome, and dual-channel tool results.
 *
 * Dual-channel invariant: `modelContent` is what history /
 * the model read; GUI summaries come from `displaySummary` or `formatToolResult`
 * over the trailer-stripped body. Never rebuild model history from StoreMessage
 * display text. See `dual-channel.ts`.
 */

export type AirlockMode = "off" | "observe" | "enforce";

export interface FidelityReport {
  requested: Record<string, number>;
  delivered: Record<string, number>;
  dropped: Array<{ what: string; why: string; remedy: string }>;
  normalizations: string[];
}

/** Typed fact about how the harness handled a call; `renderModelContent` writes its one line. */
export interface OutcomeNote {
  code: string;
  fields?: Record<string, string | number>;
}

export type ToolOutcome<Out = unknown> =
  | { status: "ok"; value: Out; notes?: OutcomeNote[] }
  | { status: "ok_partial"; value: Out; fidelity: FidelityReport; notes?: OutcomeNote[] }
  | { status: "error"; error: { code: string; message: string; retryable?: boolean } };

/**
 * A call the harness answered itself without running it. `renderHarnessAnswer`
 * is the one writer of the model-facing head.
 */
export interface HarnessAnswer {
  status: "not_run";
  code: string;
  fields?: Record<string, string | number>;
  /** The instruction the model acts on, after the head line. */
  body?: string;
}

export interface ToolOutcomePresentation {
  status: ToolOutcome["status"];
  fidelity?: FidelityReport;
  error?: { code: string; message: string; retryable?: boolean };
}

export interface AirlockInputReport {
  rawArguments: string;
  canonicalArguments?: string;
  validationErrors: Array<{ path: string; message: string }>;
  normalizations: string[];
}

/** Optional GUI-facing actions list (`actions[]` — expand-only, never history). */
export type AirlockDisplayActions = string[];

export interface AirlockModelAttachment {
  mediaType: string;
  text: string;
}

export interface AirlockExecutionResult {
  /**
   * Authoritative tool output for post-effects / machine parsing.
   * May still include a dual-channel trailer before finalize splits it.
   */
  rawContent: string;
  /**
   * What the model reads in history (after outcome rendering + attachment
   * append). Must not include display-only trailers.
   */
  modelContent: string;
  outcome: ToolOutcome;
  input: AirlockInputReport;
  /** Short GUI summary when the tool supplied one (else event-bridge formats). */
  displaySummary?: string;
  /** Catalog phrase behind `displaySummary` (GUI only). */
  displayPhrase?: import("../../contracts/presentation-types.js").DisplayPhrase;
  /** Expand-only action lines for presentation — never written to model history. */
  displayActions?: AirlockDisplayActions;
  /** Model-only extras already folded into `modelContent` when present. */
  modelAttachments?: AirlockModelAttachment[];
  /** Local citation sources (GUI only). */
  sources?: import("./dual-channel.js").DualChannelSource[];
  /** MCP App view of this result (GUI only, `contracts/mcp-app-meta.ts`). */
  mcpApp?: import("../../contracts/mcp-app-meta.js").McpAppChannel;
  /** Expanded-row body of this result (GUI only, `display-detail.ts`). */
  detail?: import("../../contracts/presentation-types.js").StepDetail;
  /** Harness-only evidence stripped from model/display content. */
  structuredEvidence?: { failingTests?: string[] };
}
