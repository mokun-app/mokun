/**
 * Answer-channel control-audience backstop.
 *
 * Text leaves the answer only when its origin is proven: tagged control
 * injections and canaries by their structure, quoted control text by verbatim
 * comparison against the control bodies of this request. Nothing is removed
 * for what it is called, and nothing inside code is ever touched.
 */

import {
  foldForMatch,
  latinEquivalentCutIndex,
  latinEquivalentLength,
  segmentSentences,
  segmentWords
} from "../../utils/text-segmentation.js";
import { removeSpans } from "../../utils/text-utils.js";
import { NOTICE_HEAD_TRAITS } from "../provenance/control-notice-heads.js";
import {
  controlInjectionBodies,
  textContainsControlCanary
} from "../provenance/control-injection.js";

const SYSTEM_REMINDER_OPEN_RE = /<system-reminder>/gi;
const SYSTEM_REMINDER_CLOSE_RE = /<\/system-reminder>/gi;

/** Structured repair-packet JSON dump — strip as a block, not by paraphrase. The bound on the header keeps a run of unclosed openers from rescanning the whole text. */
const REPAIR_PACKET_OPEN_RE = /\[REPAIR PACKET[^\]]{0,4096}\]\s*\{/gi;
const REPAIR_PACKET_CLOSE_RE = /\}(?=\s*(?:\n\s*\[|$))/gi;

const CONTROL_CANARY_LINE_RE =
  /(?:<!--\s*mokun-cx:[a-z0-9-]+\s*-->|mokun-cx:[a-z0-9-]+|\bcx-[a-f0-9]{16}\b)/gi;

/** Stable fingerprints always present in the echo comparison corpus: the echo heads of the registry, then control prose. */
const BASELINE_CONTROL_FINGERPRINTS = [
  ...Object.entries(NOTICE_HEAD_TRAITS).flatMap(([head, traits]) =>
    traits.echo ? [`[${head}]`] : []
  ),
  "Execution contract",
  "call `enable_mcp_server`",
  "skip the tracker",
  "End of guidance. Begin",
  "Exploration limit reached",
  "You have already re-read",
  "Required next action:",
  "Exit condition:",
  "<system-reminder>",
  "You are Mokun, a single autonomous coding agent"
];
/** Fenced code, or fenced code and inline code spans; an unclosed fence runs to the end. */
const FENCE_RE = /(?:```|~~~)[\s\S]*?(?:```|~~~|$)/g;
const CODE_RE = /(?:```|~~~)[\s\S]*?(?:```|~~~|$)|`[^`\n]*`/g;

/** `fn` applied to the text between the matches of `code`; the matches pass through. */
function mapOutsideCode(text: string, code: RegExp, fn: (prose: string) => string): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(code)) {
    out += fn(text.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + fn(text.slice(last));
}

/** One removal of answer text: how much and by which proof, never the text. */
export interface EchoRemoval {
  source: "structural" | "span";
  chars: number;
}

/** Tagged control blocks, repair packets and canaries outside code. */
function stripStructural(text: string): { text: string; chars: number } {
  let chars = 0;
  const drop = (match: string) => {
    chars += match.length;
    return "";
  };
  const dropSpans = (prose: string, open: RegExp, close: RegExp): string => {
    const kept = removeSpans(prose, open, close);
    chars += prose.length - kept.length;
    return kept;
  };
  const stripped = mapOutsideCode(text, CODE_RE, (prose) =>
    dropSpans(
      dropSpans(prose, SYSTEM_REMINDER_OPEN_RE, SYSTEM_REMINDER_CLOSE_RE),
      REPAIR_PACKET_OPEN_RE,
      REPAIR_PACKET_CLOSE_RE
    ).replace(CONTROL_CANARY_LINE_RE, drop)
  );
  return { text: normalizeUncontrolledProse(stripped), chars };
}

/**
 * Strip tagged control injections (`<system-reminder>`, canaries, the exact
 * repair-packet block) from assistant text destined for the GUI. Echoes of
 * untagged control text need the request's corpus: {@link removeEchoedSpans}.
 */
export function stripHarnessControlProse(text: string): string {
  return text ? stripStructural(text).text : text;
}

/** Patterns {@link stripHarnessControlProse} acts on; a `false` scan proves it only tidies blanks. */
const HARNESS_CONTROL_SIGNAL_RES: readonly RegExp[] = [
  /<system-reminder/i,
  /\[REPAIR PACKET/i,
  /mokun-cx/i,
  new RegExp(CONTROL_CANARY_LINE_RE.source, "i")
];

/**
 * True when `text` might hold anything `stripHarnessControlProse` removes. A
 * `false` is a guarantee: the result is then `normalizeUncontrolledProse(text)`.
 */
export function hasHarnessControlSignal(text: string): boolean {
  return HARNESS_CONTROL_SIGNAL_RES.some((re) => re.test(text));
}

/** A blank-line run outside code collapses to one blank line; the ends are trimmed. */
export function normalizeUncontrolledProse(text: string): string {
  return mapOutsideCode(text, CODE_RE, (prose) =>
    prose.replace(/\n\n(?:[^\S\n]*\n)+/g, "\n\n")
  ).trim();
}

/**
 * Sentences of a control or answer line, pieces keeping their trailing space.
 * A `[HEAD]` tag of the control format ends a piece too: ICU reads it as the
 * start of the sentence after it, so a quoted sentence would never match.
 */
function controlSentences(text: string): string[] {
  return segmentSentences(text).flatMap((sentence) => sentence.split(/(?<=\]\s)/u));
}

const normalizeForMatch = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Remove from the answer only what a control body of this request says
 * verbatim: a sentence of 48+ Latin-equivalent characters found in one body,
 * or a whole line that is a line of one. Fenced code and anything the user
 * wrote themselves stay; nothing after a removed span goes with it.
 */
export function removeEchoedSpans(
  answer: string,
  corpus: string,
  userPromptText = ""
): { text: string; chars: number } {
  const rawBodies = controlInjectionBodies(corpus);
  const bodies = rawBodies.map(normalizeForMatch);
  const controlLines = new Set(
    rawBodies.flatMap((body) => body.split("\n").map(normalizeForMatch)).filter(Boolean)
  );
  if (controlLines.size === 0) return { text: answer, chars: 0 };
  const userText = normalizeForMatch(userPromptText);
  const quotedByUser = (piece: string) => userText.includes(piece);
  const isSpan = (piece: string) => {
    const normalized = normalizeForMatch(piece);
    return (
      latinEquivalentLength(normalized) >= STEERING_SPAN_FLOOR_CHARS &&
      bodies.some((body) => body.includes(normalized)) &&
      !quotedByUser(normalized)
    );
  };
  let chars = 0;
  const keepLine = (line: string): string | null => {
    const normalized = normalizeForMatch(line);
    if (!normalized) return line;
    if (controlLines.has(normalized) && !quotedByUser(normalized)) {
      chars += line.length;
      return null;
    }
    const pieces = controlSentences(line);
    const kept = pieces.filter((piece) => !isSpan(piece)).join("");
    if (kept.length === line.length) return line;
    chars += line.length - kept.length;
    return kept.trim() ? kept : null;
  };
  const removed = mapOutsideCode(answer, FENCE_RE, (prose) =>
    prose
      .split("\n")
      .map(keepLine)
      .filter((line): line is string => line !== null)
      .join("\n")
  );
  return { text: chars > 0 ? normalizeUncontrolledProse(removed) : answer, chars };
}

/**
 * Latin-equivalent length from which a control sentence counts as a span.
 * @provenance calibrated
 * Calibrated with {@link STEERING_SPAN_SHARE} on `embeddings/calibration/packs-steering-echo.ts`.
 */
const STEERING_SPAN_FLOOR_CHARS = 48;

/**
 * Folded words of a text in any script (`Intl.Segmenter`), at least five Latin
 * characters' worth, so "Überprüfung" stays one token and a Japanese answer
 * still yields some.
 */
function significantTokens(text: string): Set<string> {
  const tokens = segmentWords(foldForMatch(text)).filter(
    (token) => latinEquivalentLength(token) >= 5
  );
  return new Set(tokens);
}

/**
 * Share of the answer quoting steering spans verbatim at which it counts as an
 * echo, in Latin equivalents. Calibrated on the same pack (en de es fr ru ar ja
 * zh th answers; controls in en, ja, zh), spans cut from the control texts
 * without their injection wrapper: pasted or reflowed controls score min 0.48 /
 * median 0.88 (tune, n=50; two tails shorter than a 48-character span score 0,
 * min is of the other 48) and min 0.46 / median 0.89 (held-out, n=35); answers that quote one control
 * sentence inside an explanation, in Latin or Chinese, score max 0.39 (tune,
 * n=58) and 0.50 (held-out, n=32, one answer that is half quotation).
 */
export const STEERING_SPAN_SHARE = 0.45; // @provenance calibrated
/** Quoted characters that make an echo of any answer, however long. */
const STEERING_SPAN_CAP_CHARS = 400;
/**
 * Fraction of an answer's tokens found in the steering corpus at which it counts
 * as an echo. Calibrated on `embeddings/calibration/packs-steering-echo.ts`
 * (invented answers; the user's words and the TOOL CONTEXT are excluded as in
 * the live call): paraphrases that keep a control's words score min 0.77 / p10
 * 0.88 / median 0.95 (tune, n=60) and min 0.80 (held-out, n=42); legitimate
 * answers about the same work, in a dozen languages, median 0.26 / p90 0.53 / max
 * 0.75 (tune, n=53) and max 0.79 (held-out, n=28). A completion that reports
 * the steered work reuses the control's vocabulary, so the line sits above the
 * narrations (0.55 flagged 8 of 53 tune and 6 of 28 held-out answers).
 */
export const STEERING_TOKEN_OVERLAP_SHARE = 0.75; // @provenance calibrated

/**
 * Latin-equivalent characters of spans (48+, matched by their first 96) of the
 * corpus that the answer quotes, over the answer length capped so that
 * {@link STEERING_SPAN_CAP_CHARS} quoted characters reach
 * {@link STEERING_SPAN_SHARE}. 0 below 80 on either side.
 */
export function steeringSpanShare(answer: string, corpus: string): number {
  const normalizedAnswer = normalizeForMatch(answer);
  const rawBodies = controlInjectionBodies(corpus);
  const answerLength = latinEquivalentLength(normalizedAnswer);
  if (answerLength < 80 || latinEquivalentLength(rawBodies.map(normalizeForMatch).join(" ")) < 80) {
    return 0;
  }
  let hitChars = 0;
  for (const body of rawBodies) {
    // Cut before lowercasing: sentence boundaries depend on the capital that follows.
    for (const raw of controlSentences(body)) {
      const span = normalizeForMatch(raw);
      const spanLength = latinEquivalentLength(span);
      if (spanLength < STEERING_SPAN_FLOOR_CHARS) continue;
      const head = span.slice(0, latinEquivalentCutIndex(span, 96));
      if (normalizedAnswer.includes(head)) hitChars += spanLength;
    }
  }
  return hitChars / Math.min(answerLength, STEERING_SPAN_CAP_CHARS / STEERING_SPAN_SHARE);
}

/**
 * Share of the answer's significant tokens that occur in the steering corpus
 * and not in the user's own words; null when the answer is too short (< 8
 * tokens) or the corpus has none.
 */
export function steeringTokenOverlap(
  answer: string,
  corpus: string,
  userPromptText = ""
): number | null {
  const userTokens = significantTokens(userPromptText);
  const answerTokens = significantTokens(answer);
  const corpusTokens = significantTokens(corpus);
  if (answerTokens.size < 8 || corpusTokens.size === 0) return null;
  let overlap = 0;
  for (const token of answerTokens) {
    if (corpusTokens.has(token) && !userTokens.has(token)) overlap++;
  }
  return overlap / answerTokens.size;
}

export interface SteeringEchoAssessment {
  /** Fraction of answer tokens that also appear in steering corpus. */
  ratio: number;
  /** Token-overlap share against the corpus; null when the answer is too short to compare. */
  tokenOverlap: number | null;
  /** Share of the answer that quotes steering spans verbatim ({@link steeringSpanShare}). */
  spanShare: number;
  /** True when the answer is mostly / entirely harness steering. */
  isMostlyEcho: boolean;
  /** Answer with control prose removed (may still be non-empty user prose). */
  cleaned: string;
  /** What `cleaned` lost besides the whole-answer echo, by proof and size (no text). */
  removals: readonly EchoRemoval[];
}

/** Verdicts reached before any comparison (canary, empty) carry no signals and no partial removal. */
const NO_SIGNALS = { tokenOverlap: null, spanShare: 0, removals: [] } as const;

export interface AssessSteeringEchoOptions {
  /** Live per-submit canary; presence in the answer is an immediate echo tripwire. */
  canary?: string | null;
  /**
   * Text that only counts for verbatim-span detection and span removal, not the
   * token-overlap ratio. The TOOL CONTEXT reminder belongs here: it is an
   * inventory of tool names and usage vocabulary, so a legitimate completion
   * answer that narrates its work ("I created hello.js with workspace_create
   * and verified with run_command") shares most of its significant tokens with
   * it. Counting that as echo would discard real answers on capable models.
   * The harness-written system prompt (mode / identity text) belongs here too.
   */
  spanOnlyCorpus?: string;
  /**
   * The user's own words are never harness echo. Run controls quote task text
   * (subject paths, expected output, evidence strings), so a correct completion
   * answer that uses the task vocabulary ("node check.js now prints Hello,
   * WORLD!") overlapped an armed control past the threshold and was discarded. Tokens
   * present in this text are excluded from the overlap ratio; span / canary
   * detection is unaffected. Spans the user wrote are never removed.
   */
  userPromptText?: string;
}

/**
 * Compare assistant text to the control corpus (baseline fingerprints + armed
 * run-controls + optional live TOOL CONTEXT). Empty live controls still use
 * the baseline so doctrine parrots are caught.
 */
export function assessSteeringEcho(
  answer: string,
  steeringCorpus: string,
  options?: AssessSteeringEchoOptions
): SteeringEchoAssessment {
  if (!answer.trim()) {
    return { ratio: 0, ...NO_SIGNALS, isMostlyEcho: false, cleaned: "" };
  }
  if (textContainsControlCanary(answer, options?.canary)) {
    return { ratio: 1, ...NO_SIGNALS, isMostlyEcho: true, cleaned: "" };
  }

  const structural = stripStructural(answer);
  const cleaned = structural.text;
  if (!cleaned.trim() && answer.trim()) {
    return { ratio: 1, ...NO_SIGNALS, isMostlyEcho: true, cleaned: "" };
  }

  const corpus = steeringCorpus.trim() || baselineSteeringCorpus();
  const spanCorpus = [corpus, options?.spanOnlyCorpus?.trim() ?? ""].filter(Boolean).join("\n");

  const tokenOverlap = steeringTokenOverlap(cleaned, corpus, options?.userPromptText);
  const spanShare = steeringSpanShare(cleaned, spanCorpus);
  const spanEcho = spanShare >= STEERING_SPAN_SHARE;
  const isMostlyEcho =
    spanEcho || (tokenOverlap !== null && tokenOverlap >= STEERING_TOKEN_OVERLAP_SHARE);
  const ratio = tokenOverlap ?? (spanEcho ? 1 : 0);
  if (isMostlyEcho) {
    return { ratio, tokenOverlap, spanShare, isMostlyEcho, cleaned: "", removals: [] };
  }
  const spans = removeEchoedSpans(cleaned, spanCorpus, options?.userPromptText);
  const removals: EchoRemoval[] = [
    ...(structural.chars > 0 ? [{ source: "structural" as const, chars: structural.chars }] : []),
    ...(spans.chars > 0 ? [{ source: "span" as const, chars: spans.chars }] : [])
  ];
  return { ratio, tokenOverlap, spanShare, isMostlyEcho, cleaned: spans.text, removals };
}

/** Baseline fingerprints always present in the echo comparison corpus. */
export function baselineSteeringCorpus(): string {
  return BASELINE_CONTROL_FINGERPRINTS.join("\n");
}

/** Join baseline + live control / TOOL CONTEXT messages into one corpus. */
export function collectSteeringCorpus(controlMessages: readonly string[]): string {
  return [
    baselineSteeringCorpus(),
    ...controlMessages.map((message) => message.trim()).filter(Boolean)
  ]
    .join("\n")
    .trim();
}
