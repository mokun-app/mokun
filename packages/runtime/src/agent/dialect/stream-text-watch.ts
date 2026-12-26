import { CallBlockProseFilter } from "./call-block-prose.js";
import { FabricationGuard, truncateAtFabrication } from "./fabrication-guard.js";
import {
  ParagraphRepeatScanner,
  RollingRepeatWindow,
  SentenceRepeatScanner
} from "./paragraph-repeat-scanner.js";
import type { StreamAccumulator } from "./stream-accumulator.js";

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

/**
 * Watches the text a model streams for the two reasons to stop reading it: it
 * started writing its own tool result, or it repeats itself. Reads the
 * accumulator after each appended chunk and looks only at the new suffix.
 */
export class StreamTextWatch {
  private cutForRepetition = false;
  private repetition: StreamRepetitionCut | null = null;
  private cutForFabrication = false;
  private fabricationGuard = new FabricationGuard();
  private fabricationScannedChars = 0;
  private fabricated: string | null = null;

  // Paragraph-fingerprint spiral detection, fed only newly streamed text.
  private contentParagraphs = new ParagraphRepeatScanner();
  private reasoningParagraphs = new ParagraphRepeatScanner(REASONING_PARAGRAPHS);
  private contentWindow = new RollingRepeatWindow();
  private contentWindowFed = 0;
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

  constructor(private readonly acc: StreamAccumulator) {}

  reset() {
    this.cutForRepetition = false;
    this.repetition = null;
    this.cutForFabrication = false;
    this.fabricationGuard = new FabricationGuard();
    this.fabricationScannedChars = 0;
    this.fabricated = null;
    this.contentParagraphs = new ParagraphRepeatScanner();
    this.reasoningParagraphs = new ParagraphRepeatScanner(REASONING_PARAGRAPHS);
    this.contentWindow = new RollingRepeatWindow();
    this.contentWindowFed = 0;
    this.reasoningWindow = new RollingRepeatWindow();
    this.reasoningSentences = new SentenceRepeatScanner();
    this.contentProse = new CallBlockProseFilter();
    this.contentProseText = "";
    this.reasoningProse = new CallBlockProseFilter();
    this.reasoningProseFed = 0;
    this.cutReasoningRepetition = true;
  }

  /** True when the stream must be cut now; call after each chunk was appended to the accumulator. */
  scan(): boolean {
    const currentContent = this.acc.content;

    // The model has started writing its own tool result — everything from here
    // is invention, and on local hardware finishing it costs seconds to minutes
    // of decode time. Cut immediately and truncate the content at the boundary
    // so the fabricated block never reaches the history or the UI.
    if (!this.cutForFabrication && currentContent) {
      const detection = this.fabricationGuard.feed(
        currentContent.slice(this.fabricationScannedChars)
      );
      this.fabricationScannedChars = currentContent.length;
      if (detection) {
        this.cutForFabrication = true;
        this.fabricated = detection.marker;
        this.acc.content = truncateAtFabrication(currentContent, detection);
        return true;
      }
    }

    const prose = this.syncContentProse(currentContent);

    // Periodic repetition — a short phrase repeated back to back
    // (`RollingRepeatWindow`). Text that merely occurs twice (a shared footer,
    // a license header) is not periodic and is never cut.
    if (!this.cutForRepetition && this.acc.toolCalls.length === 0) {
      const delta = prose.slice(this.contentWindowFed);
      this.contentWindowFed = prose.length;
      if (this.contentWindow.feed(delta)) {
        this.cutForRepetition = true;
        this.repetition = {
          detector: "rolling_window",
          channel: "content",
          unit: this.contentWindow.repeatedUnit ?? ""
        };
        return true;
      }
    }

    // Paragraph-fingerprint repetition — catches the "spiral" pattern where
    // the model repeats entire paragraphs (300-600+ chars) in a loop, which the
    // rolling window cuts only after its minimum run.
    // The scanner is fed only text appended since its last feed: O(new text).
    if (
      !this.cutForRepetition &&
      this.acc.toolCalls.length === 0 &&
      this.contentParagraphs.feed(prose.slice(this.contentParagraphs.fedChars))
    ) {
      this.cutForRepetition = true;
      this.repetition = {
        detector: "paragraph",
        channel: "content",
        unit: this.contentParagraphs.repeatedParagraph ?? ""
      };
      return true;
    }

    // Reasoning spirals — common with Qwen thinking models that never
    // graduate to tool calls while repeating the same planning paragraphs, or a
    // short phrase with no paragraph break (`RollingRepeatWindow`). Gate on the
    // O(1) size before touching the text; feed only the new suffix to both.
    if (
      this.cutReasoningRepetition &&
      !this.cutForRepetition &&
      this.acc.toolCalls.length === 0 &&
      this.acc.reasoningSize > 200
    ) {
      const cut = this.scanReasoningRepetition(this.nextReasoningProse());
      if (cut) {
        this.cutForRepetition = true;
        this.repetition = cut;
        return true;
      }
    }

    return false;
  }

  isCutForRepetition() {
    return this.cutForRepetition;
  }

  /** Which detector cut the stream and on what text — trace evidence for calibration. */
  repetitionCut(): StreamRepetitionCut | null {
    return this.repetition;
  }

  isCutForFabrication() {
    return this.cutForFabrication;
  }

  /** The result opener the model started fabricating, for the steering message. */
  fabricatedMarker() {
    return this.fabricated;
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
}
