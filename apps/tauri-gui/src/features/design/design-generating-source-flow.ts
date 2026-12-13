/**
 * How the code panel moves between two updates of the streamed source: the
 * newly arrived text is typed out over the time until the next update, and
 * the lines scroll up smoothly as it reaches a new line. Pure: the view
 * advances it when a new source arrives and asks for a frame at a time.
 * Mirrors Mac `DesignGeneratingSourceFlow.swift`.
 */

import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "@mokun/runtime/design-preview-agent";

import {
  tokenize,
  truncateTokens,
  visibleLines,
  type SourceLine,
  type SourceToken
} from "./design-generating-source-text.js";

/** The streamed end of a page: the tail text and the characters streamed so far for the whole page. */
export interface DraftSource {
  ref: string;
  tail: string;
  chars: number;
}

export interface FlowRow {
  number: number;
  /** The part of the line typed so far, tinted. */
  tokens: SourceToken[];
  /** Rows above the newest row's resting place: 0 at the bottom, negative while the row slides in. */
  lift: number;
  alpha: number;
}

export interface FlowFrame {
  rows: FlowRow[];
  /** Where the caret sits: its row's lift and the column after the last typed character. */
  caret: { lift: number; column: number } | null;
  /** Characters of the page typed so far, counting from its start. */
  typedChars: number;
  /** Whether new text is still being typed. */
  isTyping: boolean;
  /** 0 → 1 as the panel first appears. */
  appear: number;
}

/** Typing speed when updates give no pace: the runtime's draft reload interval (s). @provenance contract */
const DEFAULT_TYPING_DURATION = DESIGN_DRAFT_MIN_INTERVAL_MS / 1000;
/** Characters of an unseen tail typed out when it first arrives. Mirrors Mac. @provenance design */
const INTRO_CHARS = 500;
/** Typed characters over which a new line slides into place. Mirrors Mac. @provenance design */
const SLIDE_CHARS = 14;
/** Rows of source kept for the panel. Mirrors Mac. @provenance cap */
const MAX_ROWS = 48;

const smooth = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export class SourceFlow {
  private tail = "";
  private chars = 0;
  private lastNumber = 1;
  private lines: SourceLine[] = [];
  private tokens: SourceToken[][] = [];
  private typedFrom = 0;
  private arrival = 0;
  private firstSeen = 0;
  private typingDuration = DEFAULT_TYPING_DURATION;

  get isEmpty(): boolean {
    return this.lines.length === 0;
  }

  /** Takes a newer source; `time` is the caller's clock in seconds. */
  advance(source: DraftSource, time: number): void {
    if (source.chars === this.chars && source.tail === this.tail) return;
    const appended = source.chars - this.chars;
    const continues = this.lines.length > 0 && appended > 0 && appended <= source.tail.length;
    if (continues) {
      this.typingDuration = Math.max(0.4, Math.min(1.5, time - this.arrival));
      this.typedFrom = this.typedChars(time);
      this.lastNumber += source.tail.slice(-appended).split("\n").length - 1;
    } else {
      if (this.lines.length === 0) this.firstSeen = time;
      this.typingDuration = DEFAULT_TYPING_DURATION;
      this.typedFrom = source.chars - Math.min(source.tail.length, INTRO_CHARS);
      this.lastNumber = visibleLines(source.tail, source.chars, 1).at(-1)?.number ?? 1;
    }
    this.arrival = time;
    this.tail = source.tail;
    this.chars = source.chars;
    this.lines = visibleLines(this.tail, this.chars, MAX_ROWS, this.lastNumber);
    this.tokens = this.lines.map((line) => tokenize(line.text));
  }

  /** Characters of the page typed by `time`, counting from its start. */
  typedChars(time: number): number {
    const progress = Math.max(0, Math.min(1, (time - this.arrival) / this.typingDuration));
    return this.typedFrom + (this.chars - this.typedFrom) * progress;
  }

  frame(time: number): FlowFrame {
    const typedTail = Math.max(
      0,
      Math.min(this.tail.length, this.typedChars(time) - (this.chars - this.tail.length))
    );
    const scrolled = this.lines.map((line) => ({
      row: line.number,
      appear: smooth(
        (typedTail - line.startOffset) / Math.max(1, Math.min(SLIDE_CHARS, line.text.length))
      )
    }));
    const scroll =
      (this.lines[0]?.number ?? 1) - 1 + scrolled.reduce((sum, value) => sum + value.appear, 0);
    const rows: FlowRow[] = [];
    let caret: FlowFrame["caret"] = null;
    for (const [position, line] of this.lines.entries()) {
      const shown = scrolled[position]!;
      if (shown.appear <= 0) continue;
      const typed = Math.trunc(
        Math.max(0, Math.min(line.text.length, typedTail - line.startOffset))
      );
      const lift = scroll - shown.row;
      rows.push({
        number: line.number,
        tokens: truncateTokens(this.tokens[position]!, typed),
        lift,
        alpha: shown.appear
      });
      caret = { lift, column: typed };
    }
    return {
      rows,
      caret,
      typedChars: Math.trunc(this.typedChars(time)),
      isTyping: time - this.arrival < this.typingDuration,
      appear: smooth((time - this.firstSeen) / 0.5)
    };
  }
}
