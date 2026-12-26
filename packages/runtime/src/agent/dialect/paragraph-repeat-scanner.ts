import {
  latinEquivalentCutIndex,
  latinEquivalentLength,
  splitSentences
} from "../../utils/text-segmentation.js";

/**
 * Paragraph-fingerprint spiral detection for the live stream (answer and
 * reasoning channels). Fed only the text appended since the previous feed, so
 * each chunk costs O(new text) — re-splitting the cumulative buffer on every
 * chunk was O(total) and grew with long reasoning.
 */

/** Latin-equivalent length of a paragraph below which it is not fingerprinted. */
const MIN_PARA_FINGERPRINT_LEN = 80;
/**
 * Prefix length of a normalised paragraph used as its fingerprint, and how many
 * times that fingerprint may recur before the stream is cut.
 *
 * Structured output legitimately repeats paragraph OPENINGS: a series of
 * similar components, changelog entries, a tabular report. A short prefix
 * (160 characters) collides on the shared preamble of two such entries while
 * they differ completely afterwards.
 *
 * 320 characters makes an accidental collision require a much longer identical
 * run, and allowing the third occurrence keeps a genuine spiral bounded (it
 * repeats indefinitely, so it still trips) while giving a legitimate series the
 * room to be a series. The real spiral is additionally caught by the rolling
 * window in the stream handler.
 * @provenance design
 */
const PARA_FINGERPRINT_PREFIX_LEN = 320;
const MAX_PARA_FINGERPRINT_REPEATS = 2;

/** The first {@link PARA_FINGERPRINT_PREFIX_LEN} Latin-equivalent characters, cut on a grapheme. */
function fingerprintPrefix(para: string): string {
  return para.slice(0, latinEquivalentCutIndex(para, PARA_FINGERPRINT_PREFIX_LEN));
}

export interface ParagraphRepeatOptions {
  /**
   * Count a paragraph only when it recurs WORD FOR WORD within the last
   * `recentParagraphs` paragraphs (the reasoning channel). A model drafting
   * code in its thinking writes a function, revises it, writes it again —
   * same opening, different body, other paragraphs between; the prefix count
   * over the whole reasoning would cut those drafts. A spiral repeats exactly
   * and back to back. In this mode a paragraph inside a ``` fence is not
   * counted: reasoning quotes the same function word for word to compare it
   * ("current code: …", "after the fix: …"), and a code spiral is periodic,
   * which the rolling window catches.
   */
  recentParagraphs?: number;
}

export class ParagraphRepeatScanner {
  constructor(private readonly options: ParagraphRepeatOptions = {}) {}

  /** Paragraph fingerprints in order (recent-window mode only). */
  private readonly order: string[] = [];
  /** Text after the last complete paragraph boundary (never regex-scanned whole). */
  private pending = "";
  private pendingEndsWithNewline = false;
  /** Absolute source chars fed so far. */
  private fed = 0;
  private readonly seen = new Map<string, number>();
  private repeated: string | undefined;
  /** Recent-window mode: the paragraphs fed so far leave a ``` fence open. */
  private inFence = false;

  get fedChars(): number {
    return this.fed;
  }

  /** Fingerprint of the paragraph that tripped the cap (trace evidence), if any. */
  get repeatedParagraph(): string | undefined {
    return this.repeated;
  }

  /**
   * Append `delta` and fingerprint every paragraph it completes. A paragraph is
   * complete once a blank-line run (`\n\n+`) follows it — the same boundary
   * `text.split(/\n\n+/)` uses, so the fingerprint multiset matches a full
   * re-split. Returns true when a fingerprint recurs past the cap.
   */
  feed(delta: string): boolean {
    if (!delta) return false;
    this.fed += delta.length;
    // Pending holds no complete separator, so only its single trailing "\n"
    // can begin one — the regex scans that carry plus the delta, never pending.
    const carry = this.pendingEndsWithNewline ? "\n" : "";
    const scanBase = this.pending.length - carry.length;
    const combined = this.pending + delta;
    const separator = /\n\n+/g;
    const scan = carry + delta;
    let paraStart = 0;
    let match: RegExpExecArray | null;
    while ((match = separator.exec(scan)) !== null) {
      const paraEnd = scanBase + match.index;
      if (this.recordParagraph(combined.slice(paraStart, paraEnd))) return true;
      paraStart = paraEnd + match[0].length;
    }
    this.pending = paraStart > 0 ? combined.slice(paraStart) : combined;
    this.pendingEndsWithNewline = this.pending.length > 0 && delta.endsWith("\n");
    return false;
  }

  private recordParagraph(raw: string): boolean {
    const recent = this.options.recentParagraphs;
    if (recent !== undefined) {
      const fences = raw.split("```").length - 1;
      const code = this.inFence || fences > 0;
      if (fences % 2 === 1) this.inFence = !this.inFence;
      if (code) return false;
    }
    const para = raw.replace(/\s+/g, " ").trim();
    if (latinEquivalentLength(para) < MIN_PARA_FINGERPRINT_LEN) return false;
    if (recent !== undefined) {
      this.order.push(para);
      if (this.order.length > recent) this.order.shift();
      if (this.order.filter((seen) => seen === para).length <= MAX_PARA_FINGERPRINT_REPEATS)
        return false;
      this.repeated = fingerprintPrefix(para);
      return true;
    }
    const fp = fingerprintPrefix(para);
    const seen = (this.seen.get(fp) ?? 0) + 1;
    this.seen.set(fp, seen);
    if (seen <= MAX_PARA_FINGERPRINT_REPEATS) return false;
    this.repeated = fp;
    return true;
  }
}

/**
 * Short phrases repeated without paragraph breaks — a reasoning spiral like
 * "Building the chart layout... " ×6,000 up to the output cap, which paragraph
 * fingerprints never see. A spiral is PERIODIC: the text equals itself shifted
 * by one period for many periods. The period is the distance to the last window's
 * nearest earlier copy; the stream is cut when the text has repeated with
 * that period for `copies` more periods and at least `minRun` chars. Code
 * drafted twice in the thinking with words between the drafts is not
 * periodic — counting copies anywhere in the span would cut those. O(span) per
 * check, checked every `every` chars.
 */
export class RollingRepeatWindow {
  private recent = "";
  private sinceCheck = 0;
  private repeated: string | undefined;

  constructor(
    private readonly window = 200,
    private readonly copies = 2,
    private readonly span = 8_000,
    private readonly every = 100,
    private readonly minRun = 600
  ) {}

  /** The repeated period that tripped the window (trace evidence), if any. */
  get repeatedUnit(): string | undefined {
    return this.repeated;
  }

  feed(delta: string): boolean {
    if (!delta) return false;
    this.recent = (this.recent + delta).slice(-this.span);
    this.sinceCheck += delta.length;
    if (this.sinceCheck < this.every || this.recent.length < this.window * 2) return false;
    this.sinceCheck = 0;
    const text = this.recent;
    const tailStart = text.length - this.window;
    const previous = text.lastIndexOf(text.slice(tailStart), tailStart - 1);
    if (previous < 0) return false;
    const period = tailStart - previous;
    // How far back the text equals itself shifted by one period.
    let run = 0;
    for (let at = text.length - 1; at >= period && text[at] === text[at - period]; at--) run += 1;
    if (run < this.copies * period || run < this.minRun) return false;
    this.repeated = text.slice(text.length - Math.min(period, this.window));
    return true;
  }
}

export interface SentenceRepeatOptions {
  /** Counted sentences the share is taken over. */
  window?: number;
  /** Share of the window already seen earlier in the stream that cuts it. */
  share?: number;
}

/**
 * @provenance calibrated - the shortest spiral sentence measured in a
 * reasoning loop was 45 chars; filler such as "Wait." or "Let me check."
 * recurs in healthy reasoning.
 */
const DEFAULT_MIN_SENTENCE_LENGTH = 40;
/** @provenance calibrated - 40 sentences span ~4k chars: long enough that a run of pasted-back plans fills it. */
const DEFAULT_SENTENCE_WINDOW = 40;
/**
 * @provenance calibrated - 1,990 local reasoning blocks: outside loops the highest
 * repeat share of any 40-sentence window was 0.45 (then 0.40, 0.38; median 0); the
 * three sentence loops reached 0.82–1.00.
 */
const DEFAULT_REPEAT_SHARE = 0.7;
/** @provenance cap - a sentence fingerprint is its first 240 chars; the text between two terminators can be a whole file. */
const SENTENCE_FINGERPRINT_LEN = 240;
/** @provenance cap - text with no sentence end this long is not prose (a table, a listing); it is dropped uncounted. */
const MAX_PENDING_SENTENCE_CHARS = 4_000;

/**
 * Spirals that recombine the same sentences into paragraphs that each differ
 * ("Let me trace through the code more carefully." over and over) defeat the
 * paragraph fingerprint. This counts, per sentence long enough to carry
 * content, whether it already appeared word for word earlier in the stream,
 * and cuts when the share of such repeats over the last `window` counted
 * sentences stays at or above `share`. A model revising a draft repeats a few
 * sentences; a spiral repeats most of them. Fed only newly streamed text.
 */
export class SentenceRepeatScanner {
  private readonly minLength: number;
  private readonly window: number;
  private readonly share: number;
  private pending = "";
  private fed = 0;
  private readonly seen = new Set<string>();
  private readonly recent: boolean[] = [];
  private recentRepeats = 0;
  private repeated: string | undefined;

  constructor(options: SentenceRepeatOptions = {}) {
    this.minLength = DEFAULT_MIN_SENTENCE_LENGTH;
    this.window = options.window ?? DEFAULT_SENTENCE_WINDOW;
    this.share = options.share ?? DEFAULT_REPEAT_SHARE;
  }

  /** Absolute source chars fed so far. */
  get fedChars(): number {
    return this.fed;
  }

  /** The most recent repeated sentence when the window tripped (trace evidence). */
  get repeatedSentence(): string | undefined {
    return this.repeated;
  }

  /** Append `delta`; true once the window's repeat share reaches the threshold. */
  feed(delta: string): boolean {
    if (!delta) return false;
    this.fed += delta.length;
    const text = this.pending + delta;
    const sentences = splitSentences(text);
    // The last piece may still grow (its terminator or following space has not
    // arrived); it stays raw so a space after its terminator keeps the boundary.
    const tail = sentences.pop() ?? "";
    const tailStart = tail ? text.lastIndexOf(tail) : text.length;
    this.pending =
      text.length - tailStart > MAX_PENDING_SENTENCE_CHARS ? "" : text.slice(tailStart);
    for (const sentence of sentences) {
      if (this.record(sentence)) return true;
    }
    return false;
  }

  private record(raw: string): boolean {
    const sentence = raw.replace(/\s+/g, " ").trim();
    if (latinEquivalentLength(sentence) < this.minLength) return false;
    const key = sentence.slice(0, SENTENCE_FINGERPRINT_LEN);
    const isRepeat = this.seen.has(key);
    this.seen.add(key);
    this.recent.push(isRepeat);
    if (isRepeat) this.recentRepeats += 1;
    if (this.recent.length > this.window && this.recent.shift()) this.recentRepeats -= 1;
    if (this.recent.length < this.window || this.recentRepeats / this.window < this.share)
      return false;
    this.repeated = key;
    return true;
  }
}
