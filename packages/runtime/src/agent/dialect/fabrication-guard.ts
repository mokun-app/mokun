/**
 * Fabrication guard — stop the turn when the model starts writing its own tool
 * results.
 *
 * A tool result is host output. The moment an assistant stream emits a result
 * *opener*, everything after it is invention: the model is role-playing the
 * harness and will happily continue for hundreds of tokens, then reason on top
 * of numbers it made up. On local hardware that is seconds to minutes of decode
 * time spent producing text that must be thrown away — and if it is not thrown
 * away, the fabricated result enters the history as fact.
 *
 * Detection is deliberately narrow. Only a result opener at the *start of a
 * line* counts, and only outside fenced code, so a model explaining the
 * protocol ("results come back in a `<tool_response>` block") or writing a
 * parser is not cut off mid-sentence.
 */

import { allResultOpenTokens } from "./dialect-registry.js";

/**
 * Openers that mean fabrication regardless of the active dialect.
 *
 * Native tool calling has no result markup of its own, so the wire-shaped
 * spellings below are the ones models reach for when they imitate a transcript.
 */
const NATIVE_RESULT_MARKERS = [
  "<tool_result>",
  "<function_results>",
  "<|tool_output|>",
  '{"role":"tool"',
  '{"role": "tool"'
];

export interface FabricationDetection {
  /** Index in the scanned text where the fabricated block starts. */
  index: number;
  marker: string;
}

function buildMarkers(extra: readonly string[]): string[] {
  return [...new Set([...allResultOpenTokens(), ...NATIVE_RESULT_MARKERS, ...extra])];
}

/**
 * Incremental detector over assistant text.
 *
 * Feed the stream in arbitrary chunks; the first call that returns a detection
 * marks the boundary. The caller keeps everything before `index` and drops the
 * rest — see `truncateAtFabrication`.
 */
export class FabricationGuard {
  private readonly markers: string[];
  private text = "";
  private fenceDepth = 0;
  private scannedTo = 0;
  private detection: FabricationDetection | undefined;

  constructor(extraMarkers: readonly string[] = []) {
    this.markers = buildMarkers(extraMarkers);
  }

  get detected(): FabricationDetection | undefined {
    return this.detection;
  }

  /** Returns a detection the first time the boundary is crossed, else undefined. */
  feed(chunk: string): FabricationDetection | undefined {
    if (this.detection || !chunk) return this.detection;
    this.text += chunk;
    // Only scan whole lines: a marker is only meaningful once we know it starts
    // a line, and a partial trailing line may still grow into one.
    let newlineIdx = this.text.indexOf("\n", this.scannedTo);
    while (newlineIdx !== -1) {
      const line = this.text.slice(this.scannedTo, newlineIdx);
      const found = this.inspectLine(line, this.scannedTo);
      if (found) {
        this.detection = found;
        return found;
      }
      this.scannedTo = newlineIdx + 1;
      newlineIdx = this.text.indexOf("\n", this.scannedTo);
    }
    return undefined;
  }

  /** Scan the trailing partial line — call when the stream ends. */
  flush(): FabricationDetection | undefined {
    if (this.detection) return this.detection;
    const line = this.text.slice(this.scannedTo);
    const found = line ? this.inspectLine(line, this.scannedTo) : undefined;
    if (found) this.detection = found;
    this.scannedTo = this.text.length;
    return this.detection;
  }

  private inspectLine(line: string, offset: number): FabricationDetection | undefined {
    const trimmedStart = line.length - line.trimStart().length;
    const body = line.trim();
    if (body.startsWith("```") || body.startsWith("~~~")) {
      this.fenceDepth = this.fenceDepth === 0 ? 1 : 0;
      return undefined;
    }
    if (this.fenceDepth > 0) return undefined;
    for (const marker of this.markers) {
      if (body.startsWith(marker)) {
        return { index: offset + trimmedStart, marker };
      }
    }
    return undefined;
  }
}

/**
 * One-shot form for text that is already complete (non-streaming responses,
 * recovery paths that re-inspect a stored message).
 */
export function findFabricatedToolResult(
  text: string,
  extraMarkers: readonly string[] = []
): FabricationDetection | undefined {
  const guard = new FabricationGuard(extraMarkers);
  guard.feed(text);
  return guard.flush();
}

/** Text up to the fabrication boundary, trimmed of the dangling partial line. */
export function truncateAtFabrication(text: string, detection: FabricationDetection): string {
  return text.slice(0, detection.index).trimEnd();
}
