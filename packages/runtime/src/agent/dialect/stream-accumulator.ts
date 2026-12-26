/**
 * Stream accumulator for collecting streaming LLM response deltas into
 * coherent content, reasoning, and tool calls.
 *
 * Direct port of late-main's `StreamAccumulator` from
 * [`executor/executor.go`](references/late-main/internal/executor/executor.go:18).
 */

import type {
  ChatCompletionChunk,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import { extractReasoningText } from "../../provider/reasoning-channel.js";
import { serverRunawayReason } from "../../provider/server-runaway-stop.js";
import { normalizeForeignToolMarkup } from "./foreign-markup.js";
import { maskQuotedMarkup, outsideQuotes } from "./quoted-markup.js";
import { extractXmlFunctionCalls } from "./xml-function-calls.js";
import {
  mergeContinuations,
  type ProviderContinuation
} from "../../provider/provider-continuation.js";
import { repairJsonText } from "./json-repair.js";
import { preferStreamedToolArgumentsJson } from "./tool-arg-json.js";
import { extractReactTextToolCalls as extractReactTextToolCallsFromText } from "./react-text-tool-markup.js";
import type { Dialect, InbandDefect, InbandTool } from "./dialect-types.js";
import {
  extractInbandCalls,
  extractLeakedInbandCalls,
  type MalformedInbandCall
} from "./inband-extract.js";
import { ReasoningBuffer } from "./reasoning-buffer.js";
import {
  appendToolCallDelta,
  openToolCall,
  type ToolCallDelta,
  type ToolCallSlot
} from "./tool-call-assembly.js";
import { dedupeToolCallsBySignature } from "./tool-call-signature.js";

/**
 * Accumulates streaming deltas from an LLM chat completion into a single
 * coherent result.
 *
 * Each call to [`append()`](StreamAccumulator.append) merges one chunk's
 * delta into the running total. After the stream ends, the accumulated
 * fields contain the full response.
 */
export class StreamAccumulator {
  /** Accumulated text content from the assistant. */
  content = "";

  private readonly reasoning = new ReasoningBuffer();

  get reasoningContent(): string {
    return this.reasoning.content;
  }

  /** Byte size of accumulated reasoning — O(1), no join. */
  get reasoningSize(): number {
    return this.reasoning.size;
  }

  /** Chars ever appended this turn, including any the cap dropped — O(1). */
  get reasoningAppendedChars(): number {
    return this.reasoning.appendedChars;
  }

  /**
   * Reasoning appended at or after absolute offset `from` (see
   * {@link reasoningAppendedChars}). Text the cap already dropped is gone.
   */
  reasoningSince(from: number): string {
    return this.reasoning.since(from);
  }

  /** Accumulated tool calls, in the order they were opened. */
  toolCalls: ProviderToolCall[] = [];

  /** The call each provider tool index currently feeds (see {@link appendToolCallDelta}). */
  private readonly toolSlots = new Map<number, ToolCallSlot>();

  /**
   * Tool catalog for schema-driven dialect parsing (GLM / XML carry values
   * unquoted, so only the schema can tell a verbatim string from a JSON scalar).
   * Set per turn by the orchestrator; an empty catalog degrades to the
   * syntactic fallbacks rather than failing.
   */
  inbandTools: readonly InbandTool[] = [];

  /** True if the stream ended due to reaching the max_tokens limit. */
  isTruncated = false;

  /**
   * The server's runaway guard ended the output (`serverRunawayReason`):
   * degenerate output cut inside a call, not the output limit.
   */
  serverRunaway: string | undefined = undefined;

  /** In-band attempts booked unrepaired (cut or unfixable) this turn: call id → block text. */
  readonly bookedMalformed = new Map<string, string>();
  /** Why unparseable in-band blocks failed, where the dialect could say. */
  readonly inbandDefects: InbandDefect[] = [];

  /** Booked in-band attempts whose block never terminated (see `cutToolCall`). */
  private unterminatedInbandIds = new Set<string>();

  /**
   * Native provider continuation for this response (never truncated — unlike
   * the display reasoning ring buffer, providers validate these bytes).
   */
  continuation: ProviderContinuation[] | undefined = undefined;

  /** Hand the continuation to exactly one history message. */
  takeContinuation(): ProviderContinuation[] | undefined {
    const continuation = this.continuation;
    this.continuation = undefined;
    return continuation;
  }

  /**
   * Merge a single streaming chunk delta into the accumulated state.
   *
   * @param chunk — a `ChatCompletionChunk` from the SSE stream
   */
  append(chunk: ChatCompletionChunk): void {
    const choices = chunk.choices;
    if (!choices || !choices.length) return;

    const runaway = serverRunawayReason(choices[0]);
    if (runaway !== undefined) {
      this.serverRunaway = runaway;
    } else if (choices[0]?.finish_reason === "length") {
      this.isTruncated = true;
    }

    const delta = choices[0]?.delta;
    if (!delta) return;

    if (delta.continuation?.length) {
      this.continuation = mergeContinuations(this.continuation, delta.continuation);
    }

    // Accumulate text content.
    const content = (typeof delta.content === "string" && delta.content) ?? "";
    if (content) {
      this.content += content;
    }

    // Accumulate reasoning — aliases folded to the canonical channel.
    const reasoning = extractReasoningText(delta);
    if (typeof reasoning === "string" && reasoning) {
      this.reasoning.append(reasoning);
    }

    const rawToolCalls: unknown = (delta as { tool_calls?: unknown }).tool_calls;
    if (!Array.isArray(rawToolCalls)) return;
    for (const deltaToolCall of rawToolCalls as ToolCallDelta[]) {
      appendToolCallDelta(this.toolCalls, this.toolSlots, deltaToolCall);
    }
  }

  /** Reset all accumulated state for reuse in a new turn. */
  reset(): void {
    this.content = "";
    this.reasoning.replace("");
    this.toolCalls = [];
    this.toolSlots.clear();
    this.bookedMalformed.clear();
    this.inbandDefects.length = 0;
    this.unterminatedInbandIds.clear();
    this.isTruncated = false;
    this.serverRunaway = undefined;
    this.continuation = undefined;
  }

  /**
   * Check whether the accumulator currently holds any tool calls with
   * valid (non-empty) function names.
   */
  hasToolCalls(): boolean {
    return this.toolCalls.some((tc) => tc.function.name.trim().length > 0);
  }

  /**
   * Primary tool-call path in dialect mode: parse `content` with the dialect
   * the model was asked to speak, strip the blocks, and return the calls.
   *
   * Reasoning is scanned too — local templates routinely close the thinking
   * block *after* the call the model already emitted, which strands a perfectly
   * good call in `reasoning_content`.
   */
  extractInbandToolCalls(dialect: Dialect): ProviderToolCall[] {
    const fromContent = extractInbandCalls(this.content, dialect, this.inbandTools);
    if (fromContent.calls.length > 0 || fromContent.malformed.length > 0) {
      this.content = fromContent.cleaned;
      return [...fromContent.calls, ...this.admitMalformedInbandCalls(fromContent.malformed)];
    }
    const reasoning = this.reasoningContent;
    if (!reasoning) return [];
    const fromReasoning = extractInbandCalls(reasoning, dialect, this.inbandTools);
    if (fromReasoning.calls.length > 0) {
      this.reasoning.replace(fromReasoning.cleaned);
      return fromReasoning.calls;
    }
    // A broken block in reasoning is the attempt only when nothing was said.
    if (fromReasoning.malformed.length > 0 && !this.content.trim()) {
      this.reasoning.replace(fromReasoning.cleaned);
      return this.admitMalformedInbandCalls(fromReasoning.malformed);
    }
    return [];
  }

  /**
   * Attempted calls whose block did not parse join the native malformed-call
   * plane: arguments that the shared repair (`preferStreamedToolArgumentsJson`,
   * same as `filterValidToolCalls`) can fix run; everything else is booked into
   * `toolCalls` as a raw call, which is exactly what `handleMalformedToolJson`
   * and the truncated-write gate read for a broken native call. A cut call is
   * never completed by repair — that would run it with narrowed input.
   */
  private admitMalformedInbandCalls(malformed: readonly MalformedInbandCall[]): ProviderToolCall[] {
    const repaired: ProviderToolCall[] = [];
    for (const block of malformed) {
      const name = block.name ?? "";
      const rawArguments = block.rawArguments ?? "";
      const args =
        name && rawArguments && !block.unterminated
          ? preferStreamedToolArgumentsJson(rawArguments)
          : null;
      const call: ProviderToolCall = {
        id: `call_inband_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`,
        type: "function",
        function: { name, arguments: args ?? rawArguments }
      };
      if (args) {
        repaired.push(call);
      } else {
        this.bookedMalformed.set(call.id, block.raw);
        if (block.defect) this.inbandDefects.push(block.defect);
        if (block.unterminated) this.unterminatedInbandIds.add(call.id);
        this.toolCalls.push(call);
      }
    }
    return repaired;
  }

  /**
   * Detect and extract XML-format tool calls that some local models (e.g. Qwen variants)
   * emit instead of OpenAI-style JSON tool_calls.
   *
   * Supported formats:
   *   <tool_call><function=name><parameter=key>value</parameter>...</function></tool_call>
   *   <tool_call>{"name":"fn","arguments":{...}}</tool_call>
   *   <functioncall>{"name":"fn","arguments":{...}}</functioncall>
   *
   * When XML tool calls are found this method:
   *   1. Strips all XML tool call blocks from `this.content`
   *   2. Returns the parsed ProviderToolCall[] (does NOT push to this.toolCalls)
   *
   * Returns an empty array if no XML tool calls are detected.
   */
  extractXmlToolCalls(): ProviderToolCall[] {
    // Leaked native syntax of any family (DSML, Kimi, Harmony, Gemma 4,
    // Mistral, MiniMax, Hy, Seed-OSS, …) becomes a canonical shape first.
    const source = outsideQuotes(this.content, normalizeForeignToolMarkup);
    const wrapped = extractXmlFunctionCalls(source, "wrapped");
    const extracted = [...wrapped.calls];
    let cleaned = wrapped.cleaned;

    // Every delimited dialect block (`<tool_call>{json}`, `<tool_call>arg_key`,
    // `<functioncall>{json}`, `<invoke name=…>`) goes through the dialect
    // scanner: it survives nested braces, stringified argument objects and
    // surrounding prose, and each new dialect extends it for free.
    const leaked = extractLeakedInbandCalls(cleaned, this.inbandTools);
    if (leaked.calls.length > 0 || leaked.malformed.length > 0) {
      extracted.push(...leaked.calls, ...this.admitMalformedInbandCalls(leaked.malformed));
      cleaned = leaked.cleaned;
      if (extracted.length === 0) this.content = cleaned;
    }

    const orphan = extractXmlFunctionCalls(cleaned, "orphan");
    extracted.push(...orphan.calls);
    if (extracted.length > 0) this.content = orphan.cleaned.trim();

    // Qwen3.5/3.6 also put calls inside thinking blocks.
    const reasoningContent = outsideQuotes(this.reasoningContent, normalizeForeignToolMarkup);
    if (reasoningContent && extracted.length === 0) {
      const leakedInReasoning = extractLeakedInbandCalls(reasoningContent, this.inbandTools);
      if (leakedInReasoning.calls.length > 0) {
        this.reasoning.replace(leakedInReasoning.cleaned);
        return leakedInReasoning.calls;
      }
      if (leakedInReasoning.malformed.length > 0 && !this.content.trim()) {
        this.reasoning.replace(leakedInReasoning.cleaned);
        return this.admitMalformedInbandCalls(leakedInReasoning.malformed);
      }
      const inReasoning = extractXmlFunctionCalls(reasoningContent, "orphan");
      if (inReasoning.calls.length > 0) {
        extracted.push(...inReasoning.calls);
        this.reasoning.replace("");
      }
    }

    return extracted;
  }

  /**
   * Recover ReAct-style `[tools] action: … action_input: … [/tools]` blocks
   * that some local models emit as plain text instead of native tool_calls.
   * Strips matched blocks from `content` in-place (same contract as XML recovery).
   */
  extractReactTextToolCalls(): ProviderToolCall[] {
    const quoted = maskQuotedMarkup(this.content);
    const { calls, cleaned } = extractReactTextToolCallsFromText(quoted.text);
    if (calls.length > 0) {
      this.content = quoted.restore(cleaned);
    }
    if (calls.length === 0 && this.reasoningContent) {
      const reasoning = maskQuotedMarkup(this.reasoningContent);
      const fromReasoning = extractReactTextToolCallsFromText(reasoning.text);
      if (fromReasoning.calls.length > 0) {
        this.reasoning.replace("");
        return fromReasoning.calls.map(reasoning.restoreCall);
      }
    }
    return calls.map(quoted.restoreCall);
  }

  /**
   * Repair malformed tool-call argument JSON from small local models.
   * Exposed for regression tests and eval harnesses — delegates to the
   * shared json-repair plane (no parallel heuristic stack here).
   */
  repairToolCallArguments(str: string): string | null {
    return repairJsonText(str, { extractFromProse: true });
  }

  /**
   * Calls the model attempted that no repair makes executable — a broken native
   * call or an unparseable in-band block booked by `admitMalformedInbandCalls`.
   * Empty provider deltas (no name, no arguments) are not attempts.
   */
  failedToolCallAttempts(): ProviderToolCall[] {
    return this.toolCalls.filter((tc) => {
      if (this.bookedMalformed.has(tc.id)) return true;
      const name = tc.function.name.trim();
      const args = tc.function.arguments.trim();
      if (!name && !args) return false;
      return !name || preferStreamedToolArgumentsJson(tc.function.arguments) === null;
    });
  }

  /** The call the output limit or a server runaway guard left open, if any. */
  cutToolCall(): ProviderToolCall | undefined {
    if (!this.isTruncated && this.serverRunaway === undefined) return undefined;
    return openToolCall(this.toolCalls, this.unterminatedInbandIds, this.bookedMalformed);
  }

  /**
   * Filter out tool calls whose arguments are not valid JSON.
   * Attempts to repair common JSON errors from small MoE models before discarding.
   */
  filterValidToolCalls(): ProviderToolCall[] {
    const seenIds = new Set<string>();
    const validCalls: ProviderToolCall[] = [];

    for (const tc of this.toolCalls) {
      if (tc.function.name.trim().length === 0) continue;
      if (seenIds.has(tc.id)) continue;
      seenIds.add(tc.id);

      // Prefer streamed bytes when already valid JSON — re-stringify for history
      // destroys llama.cpp KV reuse of the just-generated tool-call span.
      // normalizeToolArgumentsJson remains the repair fallback + execution plane.
      const stabilized = preferStreamedToolArgumentsJson(tc.function.arguments);
      if (stabilized) {
        validCalls.push({
          ...tc,
          function: { ...tc.function, arguments: stabilized }
        });
      }
    }

    return dedupeToolCallsBySignature(validCalls);
  }
}
