import type {
  ChatCompletionChunk,
  StreamingTelemetryCallbacks
} from "../../provider/openai-compatible-gateway.js";
import { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { StreamTextWatch, type StreamRepetitionCut } from "../dialect/stream-text-watch.js";
import type { AgentEventEmitter } from "../events.js";
import { mergeReasoningContent, splitThinkingContent } from "./empty-turn-policy.js";
import {
  evaluateStreamWritePaths,
  type StreamWritePathPolicyContext,
  type StreamWritePathVerdict
} from "../turn/write/stream-write-path-policy.js";

export type { StreamRepetitionCut };

/**
 * Cadence of the tokens-per-second telemetry event; a readout that changes four times a second
 * reads as live without flooding the event stream.
 * @provenance design
 */
const TOKEN_RATE_INTERVAL_MS = 250;

// Faster content emission interval for responsive UI updates.
// 50ms keeps UI updates as smooth as a native tool-call parser's.
const CONTENT_EMIT_INTERVAL_MS = 50; // @provenance design

/** A structured-tool envelope starts as a JSON object (optionally fenced). */
const STRUCTURED_ENVELOPE_PREFIX_RE = /^\s*(?:```(?:json)?\s*)?\{/;

export class StreamHandler {
  private lastContentEmit = 0;
  private streamCutForWritePath = false;
  private writePathAbort: Extract<StreamWritePathVerdict, { action: "abort" }> | null = null;
  /** Set per turn from assemble-request — skill owns_output path airlocks etc. */
  writePathPolicyCtx: StreamWritePathPolicyContext | null = null;
  private readonly writePathSettled = new Set<number>();
  /** Fabricated tool results and repetition in the streamed text. */
  private readonly text: StreamTextWatch;

  suppressStructuredToolEnvelopePreview = false;

  // Telemetry state
  private promptProgressValue = -1;
  private firstTokenAt: number | null = null;
  private totalCompletionTokens = 0;
  private tokenRateTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly orchestratorId: string,
    private readonly eventEmitter: AgentEventEmitter,
    private readonly acc: StreamAccumulator,
    telemetry?: StreamingTelemetryCallbacks
  ) {
    this.text = new StreamTextWatch(acc);
    // Set up telemetry callbacks
    if (telemetry) {
      const upstreamOnPromptTokens = telemetry.onPromptTokens;
      telemetry.onPromptProgress = (progress: number) => {
        this.promptProgressValue = progress;
        this.eventEmitter.emit({
          type: "stream_telemetry",
          orchestratorId: this.orchestratorId,
          promptProgress: progress
        });
      };

      telemetry.onPromptTokens = (count: number) => {
        upstreamOnPromptTokens?.(count);
        this.eventEmitter.emit({
          type: "stream_telemetry",
          orchestratorId: this.orchestratorId,
          promptTokens: count
        });
      };

      telemetry.onPromptDone = () => {
        // Start token rate tracking when prompt processing ends
        this.firstTokenAt = Date.now();
        if (this.tokenRateTimer) clearInterval(this.tokenRateTimer);
        this.tokenRateTimer = setInterval(() => {
          if (this.firstTokenAt && this.totalCompletionTokens > 0) {
            const elapsed = (Date.now() - this.firstTokenAt) / 1000;
            const tps = this.totalCompletionTokens / elapsed;
            this.eventEmitter.emit({
              type: "stream_telemetry",
              orchestratorId: this.orchestratorId,
              tokensPerSecond: Math.round(tps * 10) / 10
            });
          }
        }, TOKEN_RATE_INTERVAL_MS);
      };

      telemetry.onFirstToken = (at: number) => {
        this.firstTokenAt = at;
      };

      telemetry.onCompletionTokens = (delta: number) => {
        if (delta < 0) {
          // Negative value = "set exact total" signal from the final usage chunk.
          // Emit a completionTokensTotal event to correct any delta-counting drift.
          const exact = -delta;
          this.totalCompletionTokens = exact;
          this.eventEmitter.emit({
            type: "stream_telemetry",
            orchestratorId: this.orchestratorId,
            completionTokensTotal: exact
          });
        } else {
          this.totalCompletionTokens += delta;
          // Emit cumulative completion token count so the UI can display it.
          this.eventEmitter.emit({
            type: "stream_telemetry",
            orchestratorId: this.orchestratorId,
            completionTokensDelta: delta
          });
        }
      };
    }
  }

  /** Off while the turn runs without thinking: its reasoning channel is not judged. */
  get cutReasoningRepetition(): boolean {
    return this.text.cutReasoningRepetition;
  }

  set cutReasoningRepetition(value: boolean) {
    this.text.cutReasoningRepetition = value;
  }

  getCompletionTokenCount(): number {
    return this.totalCompletionTokens;
  }

  destroy() {
    if (this.tokenRateTimer) {
      clearInterval(this.tokenRateTimer);
      this.tokenRateTimer = null;
    }
  }

  reset() {
    this.lastContentEmit = 0;
    this.streamCutForWritePath = false;
    this.writePathAbort = null;
    this.writePathPolicyCtx = null;
    this.writePathSettled.clear();
    this.text.reset();
    this.promptProgressValue = -1;
    this.firstTokenAt = null;
    this.totalCompletionTokens = 0;
    if (this.tokenRateTimer) {
      clearInterval(this.tokenRateTimer);
      this.tokenRateTimer = null;
    }
  }

  /** Current prompt processing progress (0.0–1.0), or -1 if not available. */
  getPromptProgress(): number {
    return this.promptProgressValue;
  }

  /** Current tokens per second, or undefined if not tracking. */
  getTokensPerSecond(): number | undefined {
    if (this.firstTokenAt && this.totalCompletionTokens > 0) {
      const elapsed = (Date.now() - this.firstTokenAt) / 1000;
      return Math.round((this.totalCompletionTokens / elapsed) * 10) / 10;
    }
    return undefined;
  }

  processChunk(chunk: ChatCompletionChunk): boolean {
    const prevToolCallCount = this.acc.toolCalls.length;
    this.acc.append(chunk);
    const newToolCallsDetected = this.acc.toolCalls.length > prevToolCallCount;

    // Write-path airlock first: as soon as a closed "path" is visible in
    // partial tool args — abort before the model streams a huge content body.
    if (!this.streamCutForWritePath && this.writePathPolicyCtx && this.acc.toolCalls.length > 0) {
      const verdict = evaluateStreamWritePaths(
        this.acc.toolCalls,
        this.writePathPolicyCtx,
        this.writePathSettled
      );
      if (verdict.action === "abort") {
        this.streamCutForWritePath = true;
        this.writePathAbort = verdict;
        return true;
      }
    }

    if (this.text.scan()) return true;

    // Text is throttled; a new tool call is emitted at once so the UI shows
    // what the agent is doing without waiting for the interval.
    const now = Date.now();
    if (newToolCallsDetected || now - this.lastContentEmit >= CONTENT_EMIT_INTERVAL_MS) {
      this.lastContentEmit = now;
      this.emitContent();
    }

    return false;
  }

  /** The answer and thinking streamed so far, as the client is shown them. */
  visibleParts(): { content: string; reasoningContent: string } {
    // Structured-tool mode hides the JSON envelope, not every answer: the
    // dialect is a session latch, so a later plain-text answer must still
    // stream live. Only suppress while the content is (or starts as) an envelope.
    const hideEnvelope =
      this.suppressStructuredToolEnvelopePreview &&
      (this.acc.content.trim() === "" || STRUCTURED_ENVELOPE_PREFIX_RE.test(this.acc.content));
    let content = hideEnvelope ? "" : this.acc.content;
    let reasoningContent = this.suppressStructuredToolEnvelopePreview
      ? ""
      : this.acc.reasoningContent;
    // Some hosts emit thinking as literal `<think>…</think>` (or Harmony /
    // `<channel>`) markup INSIDE the content channel instead of
    // `reasoning_content` — LM Studio dropping `enable_thinking`, Azure-hosted
    // DeepSeek leaving an orphaned `</think>`, etc. Match open *or* close tags
    // so a closing tag alone still routes through `splitThinkingContent` (which
    // already handles orphaned closers). The final stored message runs the same
    // split; this only brings the live stream in line with it.
    if (content && /<\/?think|<\|?channel\|?>/i.test(content)) {
      const parts = splitThinkingContent(content);
      if (parts.hadThinkingMarkup) {
        content = parts.visibleContent;
        reasoningContent = mergeReasoningContent(reasoningContent, parts.reasoningContent) ?? "";
      }
    }
    return { content, reasoningContent };
  }

  emitContent() {
    this.eventEmitter.emit({
      type: "content",
      orchestratorId: this.orchestratorId,
      ...this.visibleParts(),
      toolCalls: this.acc.toolCalls.filter(Boolean)
    });
  }

  isStreamCutForRepetition() {
    return this.text.isCutForRepetition();
  }

  /** Which detector cut the stream and on what text — trace evidence for calibration. */
  getRepetitionCut(): StreamRepetitionCut | null {
    return this.text.repetitionCut();
  }

  isStreamCutForWritePath() {
    return this.streamCutForWritePath;
  }

  getWritePathAbort() {
    return this.writePathAbort;
  }

  isStreamCutForFabrication() {
    return this.text.isCutForFabrication();
  }

  /** The result opener the model started fabricating, for the steering message. */
  getFabricatedMarker() {
    return this.text.fabricatedMarker();
  }
}
