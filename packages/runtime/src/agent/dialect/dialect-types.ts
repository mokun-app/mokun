/**
 * Dialect plane — in-band tool calling in the syntax a model family was
 * actually trained on.
 *
 * mokun's default transport is native JSON tool calling; the reactive fallback
 * is the grammar-constrained `mokun_tool_envelope`. Both are structurally safe
 * but *out of distribution* for local models: Qwen3/Hermes were trained on
 * `<tool_call>{…}</tool_call>`, GLM-4.5/4.6 on an XML arg-key/arg-value block.
 * A model asked to emit a shape it never saw spends its reliability budget on
 * syntax instead of on the task.
 *
 * In dialect mode the request carries NO native `tools`. The catalog is
 * rendered into the prompt, prior tool calls and results in the history are
 * re-encoded in the same syntax (a model that sees two competing formats
 * learns neither), and the assistant stream is parsed back into tool calls by
 * a dialect scanner.
 */

/**
 * Supported in-band dialects.
 *
 * Harmony (gpt-oss) is deliberately absent: llama.cpp / LM Studio render
 * assistant message content verbatim *inside* the harmony envelope their chat
 * template builds, so emitting harmony control tokens as content would nest
 * them and corrupt the conversation. gpt-oss therefore maps to `xml`, which
 * collides with no template.
 */
export type Dialect = "hermes" | "glm" | "xml" | "qwen_xml";

/** The subset of a tool definition the dialect layer needs. */
export interface InbandTool {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

/**
 * Why a block did not parse, when the dialect knows. The retry hint renders it
 * instead of guessing at the cause.
 */
export interface InbandDefect {
  /** A declared non-array parameter was written more than once. */
  code: "repeated_parameter";
  tool: string;
  parameter: string;
  /**
   * The refused part of a multi-call block, when the block's other calls
   * parsed: the malformed event carries this text instead of the whole block.
   */
  raw?: string;
}

export type InbandScanEvent =
  | { type: "text"; text: string }
  | {
      type: "toolCall";
      name: string;
      arguments: Record<string, unknown>;
      /** The verbatim block, for traces and for error reporting. */
      raw: string;
      /** Repairs the dialect made while reading the block, for the airlock. */
      normalizations?: string[];
    }
  | {
      /**
       * A delimited call block the model wrote that does not parse — or that
       * never closed. It is an attempted call, not prose: the host routes it
       * into the malformed-tool-call plane instead of delivering it as text.
       */
      type: "malformedCall";
      /** Tool name, when the dialect could still read it from the block. */
      name?: string;
      /** Raw argument text for the shared JSON repair, when the shape carries JSON. */
      rawArguments?: string;
      /** The block never closed (stream ended or hit the token limit inside it). */
      unterminated: boolean;
      raw: string;
      defect?: InbandDefect;
    };

/**
 * Incremental parser over the assistant text stream.
 *
 * `feed` may be called with arbitrary chunk boundaries — a scanner must hold
 * back any tail that could still turn into an opening delimiter and release it
 * from `flush()` if the stream ends first.
 */
export interface InbandScanner {
  feed(chunk: string): InbandScanEvent[];
  flush(): InbandScanEvent[];
}

/**
 * The extent of one call block in model text, as regex sources without
 * capturing groups. The quoted-code reader skips the block, so code inside a
 * call's arguments is never read as a quotation.
 */
export interface CallBlock {
  /** Opening marker plus the start of a body, so a bare mention of the tag opens nothing. */
  open: string;
  /** Absent: the syntax has no closing marker. */
  close?: string;
}

export interface DialectDefinition {
  readonly dialect: Dialect;
  /**
   * Tokens that open a *tool result* block. The host emits these; the model
   * emitting one means it is fabricating its own tool output — see
   * `fabrication-guard.ts`.
   */
  readonly resultOpenTokens: readonly string[];
  /**
   * The delimiters of one call block as they stand in the model's text:
   * `closers` end an element (fixed strings), `openers` start one (tags that may
   * carry a name). The airlock reads them to spot a call that leaked into a value.
   */
  readonly callMarkup: {
    readonly closers: readonly string[];
    readonly openers: readonly RegExp[];
    /** Every whole-call shape this dialect's parser reads. */
    readonly blocks: readonly CallBlock[];
  };
  /** Teaches the call syntax. Rendered once into the system prompt. */
  readonly syntaxPrompt: string;
  createScanner(tools: readonly InbandTool[]): InbandScanner;
  renderToolCall(name: string, args: Record<string, unknown>, tools: readonly InbandTool[]): string;
  renderToolResult(name: string, text: string, isError: boolean): string;
  /** Inline-safe thinking wrapper — never chat-template control tokens. */
  renderThinking(text: string): string;
}
