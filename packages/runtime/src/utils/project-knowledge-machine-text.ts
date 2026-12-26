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

import { StepPacer, type CooperativeSteps } from "./cooperative-slice.js";
import {
  type MachineTextKind,
  type MachineSpan,
  MACHINE_TEXT_LIMITS,
  scanMachineSpans,
  SCAN_STEP_CHARS
} from "./project-knowledge-machine-spans.js";

/** What a removed span leaves behind, so neighbours stay apart and the cut stays visible. */
export const MACHINE_TEXT_MARKER = "…";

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
