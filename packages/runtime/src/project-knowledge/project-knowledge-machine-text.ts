/**
 * Machine text: valid UTF-8 that nobody wrote for a reader — base64 and hex
 * payloads, data URIs, minified bundles, number lists (path data, vectors).
 * Retrieval gets nothing from it and every chunk of it costs index bytes, so
 * the sync engine keeps such spans out of the chunks.
 *
 * Decided from structure only: ASCII symbol classes, line shape and number
 * tokens. No word lists and no letter statistics, so prose in any script
 * (Chinese, Thai, Arabic, …) is never touched by construction: every rule
 * below needs an unbroken ASCII alphabet run, a hex-group line, a number run
 * or a very long line of dense code punctuation.
 */

import { StepPacer, type CooperativeSteps } from "../utils/cooperative-slice.js";

export type MachineTextKind = "encoded" | "minified" | "numeric";

/**
 * Every threshold, with the distribution it was set from (invented corpora in
 * `project-knowledge-machine-text-fixtures.ts`: readable prose in 9 scripts,
 * unwrapped paragraphs, CSV / TSV, JSON, logs, TS / Python, Markdown tables;
 * machine base64 / hex / data URI / minified JS / SVG path data).
 */
export const MACHINE_TEXT_LIMITS = {
  /** Card-only: this share of the text inside machine spans. Readable fixtures stay below 0.01. */
  dominantShare: 0.5,
  /** A base64 / hex run inside a line. Hashes reach 128; wrapped payload lines are handled separately. */
  runChars: 160,
  /** A whole line of the base64 alphabet (MIME 76, PEM 64), at least `blockLines` of them in a row. */
  wrappedLineChars: 48,
  wrappedLineMaxChars: 200,
  blockLines: 3,
  /**
   * A payload run: distinct characters, bits per character and class mix. Hex measures 3.5–4.0 bits
   * (wrapped lines 3.5), base64 5.2–6.0 (wrapped lines 4.9) with 41 % upper case, 41 % lower case,
   * 16 % digits; an English slug 3.9–4.3 bits with no upper case, a rule line 0.
   */
  runDistinct: 12,
  hexEntropy: 3,
  base64Entropy: 4.5,
  classShare: 0.15,
  digitShare: 0.05,
  /** A hex dump line: this many hex groups, of which this share mixes digits with a–f (random groups: 0.47–0.82, numbers 0, words 0). */
  hexGroups: 8,
  hexMixedShare: 0.3,
  /** Consecutive number tokens on one line (path data of an SVG, a vector). Prose and logs stay under 12. */
  numberTokens: 20,
  /** A line this long with this little whitespace and this much operator punctuation is a bundle. */
  minifiedLineChars: 400,
  minifiedWhitespace: 0.08,
  minifiedOperators: 0.1,
  /** ASCII symbols in such a line: a bundle uses 60+, a rule line or a repeated pattern a handful. */
  minifiedDistinct: 24
} as const;

/**
 * Characters one scan covers between two pause points; the slowest path (payload statistics of a wrapped base64 line) costs about 0.5 µs per character, so a step stays under 20 ms.
 * @provenance measured
 */
const SCAN_STEP_CHARS = 32_768;

/** What a removed span leaves behind, so neighbours stay apart and the cut stays visible. */
export const MACHINE_TEXT_MARKER = "…";

interface MachineSpan {
  start: number;
  end: number;
  kind: MachineTextKind;
  hex: boolean;
}

const PAYLOAD_LINE_RE = /^[A-Za-z0-9+/_-]+={0,2}$/;
const HEX_ONLY_RE = /^[0-9a-fA-F]+$/;
const HEX_GROUP_RE = /^[0-9a-fA-F]{2,8}$/;
/** Characters between number tokens besides whitespace: list, attribute and bracket punctuation. */
const NUMBER_SEPARATORS = new Set(`,;"'<>=()[]{}|`.split("").map((char) => char.charCodeAt(0)));
const BASE64_ALPHABET = new Set(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/_-"
    .split("")
    .map((char) => char.charCodeAt(0))
);

const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isLetter = (code: number): boolean =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
/**
 * UTF-16 code unit of a tab.
 * @provenance external
 */
const CODE_UNIT_TAB = 9;
/**
 * UTF-16 code unit of a carriage return.
 * @provenance external
 */
const CODE_UNIT_CR = 13;
/**
 * UTF-16 code unit of a space.
 * @provenance external
 */
const CODE_UNIT_SPACE = 32;
const OPERATORS = new Set(";()=<>&|!?+*%^~".split("").map((char) => char.charCodeAt(0)));

/**
 * Whether an ASCII candidate (base64 alphabet only) is payload: flat character
 * statistics over its start and middle. Hex is 16 symbols at about 4 bits;
 * base64 mixes upper case, lower case and digits at about 6. Slugs, long
 * identifiers and rule lines miss one of these by a wide margin.
 */
function looksRandom(candidate: string): boolean {
  const window = 512;
  const middle = candidate.length >> 1;
  const counts = new Uint32Array(128);
  let upper = 0;
  let lower = 0;
  let digit = 0;
  let total = 0;
  const windows =
    candidate.length <= 2 * window
      ? [candidate]
      : [candidate.slice(0, window), candidate.slice(middle, middle + window)];
  for (const part of windows) {
    for (let at = 0; at < part.length; at++) {
      const code = part.charCodeAt(at);
      counts[code] = (counts[code] ?? 0) + 1;
      total += 1;
      if (code >= 65 && code <= 90) upper += 1;
      else if (code >= 97 && code <= 122) lower += 1;
      else if (isDigit(code)) digit += 1;
    }
  }
  let distinct = 0;
  let bits = 0;
  for (const count of counts) {
    if (count === 0) continue;
    distinct += 1;
    bits -= (count / total) * Math.log2(count / total);
  }
  if (distinct < MACHINE_TEXT_LIMITS.runDistinct) return false;
  if (isHexOnly(candidate)) return bits >= MACHINE_TEXT_LIMITS.hexEntropy;
  const classShare = MACHINE_TEXT_LIMITS.classShare;
  return (
    bits >= MACHINE_TEXT_LIMITS.base64Entropy &&
    upper >= total * classShare &&
    lower >= total * classShare &&
    digit >= total * MACHINE_TEXT_LIMITS.digitShare
  );
}

function isHexOnly(candidate: string): boolean {
  return HEX_ONLY_RE.test(candidate.slice(0, 1_024));
}

/** A line of mostly hex groups (xxd, hexdump -C, od): the groups mix digits with a–f the way bytes do. */
function isHexDumpLine(line: string): boolean {
  const tokens = line.trim().split(/[ \t]+/);
  let groups = 0;
  let mixed = 0;
  for (const token of tokens) {
    if (!HEX_GROUP_RE.test(token)) continue;
    groups += 1;
    if (/\d/.test(token) && /[a-fA-F]/.test(token)) mixed += 1;
  }
  return (
    groups >= MACHINE_TEXT_LIMITS.hexGroups &&
    groups >= tokens.length * 0.6 &&
    mixed >= groups * MACHINE_TEXT_LIMITS.hexMixedShare
  );
}

function* hasDigits(
  text: string,
  from: number,
  to: number,
  atLeast: number
): CooperativeSteps<boolean> {
  const pace = new StepPacer(SCAN_STEP_CHARS);
  let digits = 0;
  for (let at = from; at < to; at++) {
    const code = text.charCodeAt(at);
    if (code >= 48 && code <= 57 && ++digits >= atLeast) return true;
    if (pace.due(at - from)) yield;
  }
  return false;
}

/**
 * A token of numbers, each with an optional command letter and sign
 * (`12.5`, `-3`, `M10`, `3.25L14.75-2`). Read in one pass: a pattern with a
 * repeated optional group backtracks exponentially on long alphanumeric tokens.
 */
function isNumberToken(token: string): boolean {
  let at = 0;
  while (at < token.length) {
    if (isLetter(token.charCodeAt(at))) at += 1;
    if (token[at] === "-" || token[at] === "+") at += 1;
    const digitsStart = at;
    while (at < token.length && isDigit(token.charCodeAt(at))) at += 1;
    if (token[at] === ".") {
      at += 1;
      while (at < token.length && isDigit(token.charCodeAt(at))) at += 1;
    }
    if (at - digitsStart === 0 || (at - digitsStart === 1 && token[digitsStart] === ".")) {
      return false;
    }
  }
  return token.length > 0;
}

const isSeparator = (code: number): boolean => code <= 32 || NUMBER_SEPARATORS.has(code);

/**
 * Stretches of at least `numberTokens` number tokens in one line, as offsets
 * into the line; a lone letter between tokens (`M 10 20 L 30 40`) joins them.
 * Scanned by hand: a pattern over a multi-megabyte token overflows the regex stack.
 */
function* numberRuns(line: string): CooperativeSteps<Array<{ start: number; end: number }>> {
  const pace = new StepPacer(SCAN_STEP_CHARS);
  const runs: Array<{ start: number; end: number }> = [];
  let first = -1;
  let last = -1;
  let tokens = 0;
  const close = () => {
    if (tokens >= MACHINE_TEXT_LIMITS.numberTokens) runs.push({ start: first, end: last });
    first = last = -1;
    tokens = 0;
  };
  let at = 0;
  while (at < line.length) {
    while (at < line.length && isSeparator(line.charCodeAt(at))) at += 1;
    const start = at;
    while (at < line.length && !isSeparator(line.charCodeAt(at))) at += 1;
    if (at === start) break;
    if (pace.due(at)) yield;
    const token = line.slice(start, at);
    if (isNumberToken(token)) {
      if (first < 0) first = start;
      last = at;
      tokens += 1;
    } else if (!(token.length === 1 && isLetter(token.charCodeAt(0)))) {
      close();
    }
  }
  close();
  return runs;
}

/** Runs of at least `runChars` base64-alphabet characters (and their `=` padding) in a line. */
function* payloadRuns(line: string): CooperativeSteps<Array<{ start: number; end: number }>> {
  const pace = new StepPacer(SCAN_STEP_CHARS);
  const runs: Array<{ start: number; end: number }> = [];
  let at = 0;
  while (at < line.length) {
    if (!BASE64_ALPHABET.has(line.charCodeAt(at))) {
      at += 1;
      if (pace.due(at)) yield;
      continue;
    }
    const start = at;
    while (at < line.length && BASE64_ALPHABET.has(line.charCodeAt(at))) {
      at += 1;
      if (pace.due(at)) yield;
    }
    const alphabetEnd = at;
    while (at < line.length && at - alphabetEnd < 2 && line[at] === "=") at += 1;
    if (alphabetEnd - start >= MACHINE_TEXT_LIMITS.runChars) runs.push({ start, end: at });
  }
  return runs;
}

function* looksMinified(text: string, start: number, end: number): CooperativeSteps<boolean> {
  const pace = new StepPacer(SCAN_STEP_CHARS);
  let whitespace = 0;
  let operators = 0;
  const seen = new Uint8Array(128);
  for (let at = start; at < end; at++) {
    if (pace.due(at - start)) yield;
    const code = text.charCodeAt(at);
    if (code < 128) seen[code] = 1;
    if (code === CODE_UNIT_SPACE || code === CODE_UNIT_TAB || code === CODE_UNIT_CR)
      whitespace += 1;
    else if (OPERATORS.has(code)) operators += 1;
  }
  const length = end - start;
  let distinct = 0;
  for (const flag of seen) distinct += flag;
  return (
    whitespace < length * MACHINE_TEXT_LIMITS.minifiedWhitespace &&
    operators >= length * MACHINE_TEXT_LIMITS.minifiedOperators &&
    distinct >= MACHINE_TEXT_LIMITS.minifiedDistinct
  );
}

/** Spans of one line (offsets into `text`) — payload runs first, then number runs, then the whole line as a bundle. */
function* lineSpans(text: string, start: number, end: number): CooperativeSteps<MachineSpan[]> {
  const line = text.slice(start, end);
  const spans: MachineSpan[] = [];
  let covered = 0;
  if (line.length >= MACHINE_TEXT_LIMITS.runChars) {
    for (const run of yield* payloadRuns(line)) {
      const payload = line.slice(run.start, run.end);
      if (!looksRandom(payload)) continue;
      spans.push({
        start: start + run.start,
        end: start + run.end,
        kind: "encoded",
        hex: isHexOnly(payload)
      });
      covered += run.end - run.start;
    }
  } else if (isHexDumpLine(line)) {
    return [{ start, end, kind: "encoded", hex: true }];
  }
  if (covered >= line.length / 2) return spans;
  if (yield* hasDigits(text, start, end, MACHINE_TEXT_LIMITS.numberTokens)) {
    for (const run of yield* numberRuns(line)) {
      spans.push({ start: start + run.start, end: start + run.end, kind: "numeric", hex: false });
      covered += run.end - run.start;
    }
  }
  if (covered >= line.length / 2) return spans;
  if (
    line.length >= MACHINE_TEXT_LIMITS.minifiedLineChars &&
    (yield* looksMinified(text, start, end))
  ) {
    return [{ start, end, kind: "minified", hex: false }];
  }
  return spans;
}

/** A wrapped-payload candidate line: all base64 alphabet and payload statistics. */
function isWrappedPayloadLine(line: string): boolean {
  return (
    line.length >= MACHINE_TEXT_LIMITS.wrappedLineChars &&
    line.length < MACHINE_TEXT_LIMITS.wrappedLineMaxChars &&
    PAYLOAD_LINE_RE.test(line) &&
    looksRandom(line)
  );
}

/** Machine spans of `text`, in order. Linear in the text; lines shorter than a payload line are skipped on length alone. */
function* scanMachineSpans(text: string): CooperativeSteps<MachineSpan[]> {
  const pace = new StepPacer(SCAN_STEP_CHARS);
  const spans: MachineSpan[] = [];
  const block = { start: 0, end: 0, lines: 0, hex: false };
  const flush = () => {
    if (block.lines >= MACHINE_TEXT_LIMITS.blockLines) {
      spans.push({ start: block.start, end: block.end, kind: "encoded", hex: block.hex });
    }
    block.lines = 0;
  };
  let start = 0;
  while (start <= text.length) {
    if (pace.due(start)) yield;
    let end = text.indexOf("\n", start);
    if (end === -1) end = text.length;
    let contentEnd = end;
    if (contentEnd > start && text.charCodeAt(contentEnd - 1) === CODE_UNIT_CR) contentEnd -= 1;
    if (contentEnd - start >= MACHINE_TEXT_LIMITS.wrappedLineChars) {
      const line = text.slice(start, contentEnd);
      if (isWrappedPayloadLine(line)) {
        if (block.lines === 0) Object.assign(block, { start, hex: isHexOnly(line) });
        block.end = contentEnd;
        block.lines += 1;
      } else {
        flush();
        spans.push(...(yield* lineSpans(text, start, contentEnd)));
      }
    } else {
      flush();
    }
    if (end === text.length) break;
    start = end + 1;
  }
  flush();
  return spans;
}

const EVIDENCE: Record<MachineTextKind, string> = {
  encoded: "encoded data",
  minified: "minified code",
  numeric: "number lists"
};

interface SpanTally {
  chars: number;
  byKind: Record<MachineTextKind, number>;
  hexChars: number;
}

function tally(spans: readonly MachineSpan[]): SpanTally {
  const result: SpanTally = {
    chars: 0,
    byKind: { encoded: 0, minified: 0, numeric: 0 },
    hexChars: 0
  };
  for (const span of spans) {
    const size = span.end - span.start;
    result.chars += size;
    result.byKind[span.kind] += size;
    if (span.hex) result.hexChars += size;
  }
  return result;
}

function dominant(counts: SpanTally): { kind: MachineTextKind; evidence: string } | null {
  let best: MachineTextKind | null = null;
  for (const kind of Object.keys(counts.byKind) as MachineTextKind[]) {
    if (counts.byKind[kind] > 0 && (best === null || counts.byKind[kind] > counts.byKind[best])) {
      best = kind;
    }
  }
  if (!best) return null;
  const hex = best === "encoded" && counts.hexChars * 2 > counts.byKind.encoded;
  return {
    kind: best,
    evidence: hex ? "hex data" : best === "encoded" ? "base64 data" : EVIDENCE[best]
  };
}

export interface MachineTextReduction {
  /** The input texts, each machine span replaced by `MACHINE_TEXT_MARKER`; unchanged ones are the same strings. */
  texts: string[];
  removedChars: number;
  totalChars: number;
  /** `removedChars / totalChars`; 0 for no text. */
  share: number;
  /** What most of the removed characters were; `null` when nothing was removed. */
  verdict: { kind: MachineTextKind; evidence: string } | null;
}

/**
 * The line breaks a span covered: code chunking addresses lines by the
 * symbol plane's line numbers in the file on disk, so a cut keeps them.
 */
function lineBreaksIn(text: string, span: MachineSpan): string {
  let breaks = "";
  for (
    let at = text.indexOf("\n", span.start);
    at !== -1 && at < span.end;
    at = text.indexOf("\n", at + 1)
  ) {
    breaks += "\n";
  }
  return breaks;
}

/**
 * Cut the machine spans out of every text (the whole text: a
 * payload late in a long file is cut as well). Their characters are never
 * retrievable content, so no chunk is made of them.
 */
export function* reduceMachineTextsSteps(
  texts: readonly string[]
): CooperativeSteps<MachineTextReduction> {
  const total: SpanTally = {
    chars: 0,
    byKind: { encoded: 0, minified: 0, numeric: 0 },
    hexChars: 0
  };
  let totalChars = 0;
  const reduced: string[] = [];
  for (const text of texts) {
    totalChars += text.length;
    if (text.length < MACHINE_TEXT_LIMITS.wrappedLineChars) {
      reduced.push(text);
      continue;
    }
    const spans = yield* scanMachineSpans(text);
    if (spans.length === 0) {
      reduced.push(text);
      continue;
    }
    const counts = tally(spans);
    total.chars += counts.chars;
    total.hexChars += counts.hexChars;
    for (const kind of Object.keys(counts.byKind) as MachineTextKind[]) {
      total.byKind[kind] += counts.byKind[kind];
    }
    let out = "";
    let at = 0;
    const pace = new StepPacer(SCAN_STEP_CHARS);
    for (const span of spans) {
      out += text.slice(at, span.start) + MACHINE_TEXT_MARKER + lineBreaksIn(text, span);
      at = span.end;
      if (pace.due(at)) yield;
    }
    reduced.push(out + text.slice(at));
  }
  return {
    texts: reduced,
    removedChars: total.chars,
    totalChars,
    share: totalChars > 0 ? total.chars / totalChars : 0,
    verdict: dominant(total)
  };
}
