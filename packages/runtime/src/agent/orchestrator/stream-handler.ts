import type {
  ChatCompletionChunk,
  StreamingTelemetryCallbacks
} from "../../provider/openai-compatible-gateway.js";
import { StreamAccumulator } from "../dialect/stream-accumulator.js";
import { FabricationGuard, truncateAtFabrication } from "../dialect/fabrication-guard.js";
import { CallBlockProseFilter } from "../dialect/call-block-prose.js";
import type { AgentEventEmitter } from "../events.js";
import { mergeReasoningContent, splitThinkingContent } from "./empty-turn-policy.js";
import {
  evaluateStreamWritePaths,
  type StreamWritePathPolicyContext,
  type StreamWritePathVerdict
} from "./stream-write-path-policy.js";
import {
  ParagraphRepeatScanner,
  RollingRepeatWindow,
  SentenceRepeatScanner
} from "./paragraph-repeat-scanner.js";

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

export interface StreamRepetitionCut {
  detector: "rolling_window" | "paragraph" | "sentence";
  channel: "content" | "reasoning";
  /** The text found repeating: the rolling-window tail, the paragraph fingerprint or the sentence. */
  unit: string;
  /** The end of the cut channel's text — evidence whether it was a spiral or a draft (trace only). */
  context?: string;
}

/** Reasoning paragraphs count only when repeated word for word among the last few (`ParagraphRepeatOptions`). */
const REASONING_PARAGRAPHS = { recentParagraphs: 8 } as const;
const REPETITION_CONTEXT_CHARS = 1_500; // @provenance cap

export class StreamHandler {
  private lastContentEmit = 0;
  private contentWindowFed = 0;
  private streamCutForRepetition = false;
  private repetitionCut: StreamRepetitionCut | null = null;
  private streamCutForWritePath = false;
  private writePathAbort: Extract<StreamWritePathVerdict, { action: "abort" }> | null = null;
  /** Set per turn from assemble-request — skill owns_output path airlocks etc. */
  writePathPolicyCtx: StreamWritePathPolicyContext | null = null;
  private readonly writePathSettled = new Set<number>();
  private streamCutForFabrication = false;
  private fabricationGuard = new FabricationGuard();
  private fabricationScannedChars = 0;
  private fabricatedMarker: string | null = null;

  // Paragraph-fingerprint spiral detection, fed only newly streamed text.
  private contentParagraphs = new ParagraphRepeatScanner();
  private reasoningParagraphs = new ParagraphRepeatScanner(REASONING_PARAGRAPHS);
  private contentWindow = new RollingRepeatWindow();
  private reasoningWindow = new RollingRepeatWindow();
  // Sentences recombined into ever-different paragraphs (`SentenceRepeatScanner`).
  private reasoningSentences = new SentenceRepeatScanner();

  // Repetition judges the model's writing, never a call's arguments: an
  // in-band or leaked call block rides in the text channels, and its rows /
  // code repeat by nature (native calls never reach these channels at all).
  private contentProse = new CallBlockProseFilter();
  private contentProseText = "";
  private reasoningProse = new CallBlockProseFilter();
  private reasoningProseFed = 0;

  cutReasoningRepetition = true;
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
    this.contentWindowFed = 0;
    this.streamCutForRepetition = false;
    this.repetitionCut = null;
    this.streamCutForWritePath = false;
    this.writePathAbort = null;
    this.writePathPolicyCtx = null;
    this.writePathSettled.clear();
    this.streamCutForFabrication = false;
    this.fabricationGuard = new FabricationGuard();
    this.fabricationScannedChars = 0;
    this.fabricatedMarker = null;
    this.contentParagraphs = new ParagraphRepeatScanner();
    this.reasoningParagraphs = new ParagraphRepeatScanner(REASONING_PARAGRAPHS);
    this.contentWindow = new RollingRepeatWindow();
    this.reasoningWindow = new RollingRepeatWindow();
    this.reasoningSentences = new SentenceRepeatScanner();
    this.contentProse = new CallBlockProseFilter();
    this.contentProseText = "";
    this.reasoningProse = new CallBlockProseFilter();
    this.reasoningProseFed = 0;
    this.promptProgressValue = -1;
    this.firstTokenAt = null;
    this.totalCompletionTokens = 0;
    this.cutReasoningRepetition = true;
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

    // Check −1: write-path airlock as soon as a closed "path" is visible in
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

    const currentContent = this.acc.content;

    // Check −0.25: fabrication guard. The model has started writing its own
    // tool result — everything from here is invention, and on local hardware
    // finishing it costs seconds to minutes of decode time. Cut immediately and
    // truncate the content at the boundary so the fabricated block never
    // reaches the history or the UI.
    if (!this.streamCutForFabrication && currentContent) {
      const detection = this.fabricationGuard.feed(
        currentContent.slice(this.fabricationScannedChars)
      );
      this.fabricationScannedChars = currentContent.length;
      if (detection) {
        this.streamCutForFabrication = true;
        this.fabricatedMarker = detection.marker;
        this.acc.content = truncateAtFabrication(currentContent, detection);
        return true;
      }
    }

    const prose = this.syncContentProse(currentContent);

    // Check 1: periodic repetition — a short phrase repeated back to back
    // (`RollingRepeatWindow`). Text that merely occurs twice (a shared footer,
    // a license header) is not periodic and is never cut.
    if (!this.streamCutForRepetition && this.acc.toolCalls.length === 0) {
      const delta = prose.slice(this.contentWindowFed);
      this.contentWindowFed = prose.length;
      if (this.contentWindow.feed(delta)) {
        this.streamCutForRepetition = true;
        this.repetitionCut = {
          detector: "rolling_window",
          channel: "content",
          unit: this.contentWindow.repeatedUnit ?? ""
        };
        return true;
      }
    }

    // Check 2: paragraph-fingerprint repetition — catches the "spiral" pattern where
    // the model repeats entire paragraphs (300-600+ chars) in a loop, which the
    // rolling window cuts only after its minimum run.
    // The scanner is fed only text appended since its last feed: O(new text).
    if (
      !this.streamCutForRepetition &&
      this.acc.toolCalls.length === 0 &&
      this.contentParagraphs.feed(prose.slice(this.contentParagraphs.fedChars))
    ) {
      this.streamCutForRepetition = true;
      this.repetitionCut = {
        detector: "paragraph",
        channel: "content",
        unit: this.contentParagraphs.repeatedParagraph ?? ""
      };
      return true;
    }

    // Check 3: reasoning spirals — common with Qwen thinking models that never
    // graduate to tool calls while repeating the same planning paragraphs, or a
    // short phrase with no paragraph break (`RollingRepeatWindow`). Gate on the
    // O(1) size before touching the text; feed only the new suffix to both.
    if (
      this.cutReasoningRepetition &&
      !this.streamCutForRepetition &&
      this.acc.toolCalls.length === 0 &&
      this.acc.reasoningSize > 200
    ) {
      const cut = this.scanReasoningRepetition(this.nextReasoningProse());
      if (cut) {
        this.streamCutForRepetition = true;
        this.repetitionCut = cut;
        return true;
      }
    }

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
    return this.streamCutForRepetition;
  }

  /** Content outside call blocks so far; rebuilt if the content was rewritten. */
  private syncContentProse(content: string): string {
    if (content.length < this.contentProse.consumedChars) {
      this.contentProse = new CallBlockProseFilter();
      this.contentProseText = "";
      this.contentParagraphs = new ParagraphRepeatScanner();
      this.contentWindow = new RollingRepeatWindow();
      this.contentWindowFed = 0;
    }
    this.contentProseText += this.contentProse.push(content.slice(this.contentProse.consumedChars));
    return this.contentProseText;
  }

  /** Reasoning prose appended since the last read (absolute, cap-aware offset). */
  private nextReasoningProse(): string {
    const delta = this.acc.reasoningSince(this.reasoningProseFed);
    this.reasoningProseFed = this.acc.reasoningAppendedChars;
    return this.reasoningProse.push(delta);
  }

  /** First reasoning detector to fire on the new suffix, with the end of the text as evidence. */
  private scanReasoningRepetition(delta: string): StreamRepetitionCut | null {
    const channel = "reasoning";
    let found: Pick<StreamRepetitionCut, "detector" | "unit"> | null = null;
    if (this.reasoningParagraphs.feed(delta)) {
      found = { detector: "paragraph", unit: this.reasoningParagraphs.repeatedParagraph ?? "" };
    } else if (this.reasoningWindow.feed(delta)) {
      found = { detector: "rolling_window", unit: this.reasoningWindow.repeatedUnit ?? "" };
    } else if (this.reasoningSentences.feed(delta)) {
      found = { detector: "sentence", unit: this.reasoningSentences.repeatedSentence ?? "" };
    }
    if (!found) return null;
    const context = this.acc.reasoningContent.slice(-REPETITION_CONTEXT_CHARS);
    return { ...found, channel, context };
  }

  /** Which detector cut the stream and on what text — trace evidence for calibration. */
  getRepetitionCut(): StreamRepetitionCut | null {
    return this.repetitionCut;
  }

  isStreamCutForWritePath() {
    return this.streamCutForWritePath;
  }

  getWritePathAbort() {
    return this.writePathAbort;
  }

  isStreamCutForFabrication() {
    return this.streamCutForFabrication;
  }

  /** The result opener the model started fabricating, for the steering message. */
  getFabricatedMarker() {
    return this.fabricatedMarker;
  }
}
