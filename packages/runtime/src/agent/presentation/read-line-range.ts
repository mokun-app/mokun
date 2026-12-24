/**
 * Cursor-style `Lx-y` for workspace_read / read_artifact rail subtitles.
 *
 * Completed reads prefer the **actual** window from tool output (numbered lines /
 * footer). Args alone are only a provisional estimate while the call is in flight —
 * inventing `L1-800` after a 42-line file returned is a lie.
 */

/** Must match `DEFAULT_LINE_LIMIT` in `tools/workspace/workspace-read.ts`. */
export const DEFAULT_READ_LINE_LIMIT = 800; // @provenance contract

export interface ReadLineRange {
  start: number;
  end: number;
}

const NUMBERED_LINE_RE = /^(\d+):\s?/;
const SHOWING_LINES_RE = /[Ss]howing lines?\s+(\d+)\s*-\s*(\d+)/;
const FANOUT_SECTION_RE = /^===\s+.+\s+===\s*$/m;

/** Requested window from tool args (running / no result yet). */
export function extractRequestedReadLineRange(
  args: Record<string, unknown>
): ReadLineRange | undefined {
  // Anchor / indentation seeks resolve a block — inventing L1-800 is a lie.
  if (typeof args.anchor_line === "number" && Number.isFinite(args.anchor_line)) {
    return undefined;
  }
  if (args.mode === "indentation") return undefined;

  const offsetRaw = args.offset;
  const limitRaw = args.limit;
  const offset =
    typeof offsetRaw === "number" && Number.isFinite(offsetRaw) && offsetRaw > 0
      ? Math.floor(offsetRaw)
      : 1;
  const limit =
    typeof limitRaw === "number" && Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.floor(limitRaw)
      : DEFAULT_READ_LINE_LIMIT;
  return { start: offset, end: offset + limit - 1 };
}

/**
 * Actual window from tool output. Returns undefined for multi-file fan-out,
 * listings, errors, or vision attaches — callers should omit `Lx-y` then.
 */
export function extractActualReadLineRange(rawOutput: string): ReadLineRange | undefined {
  if (!rawOutput.trim()) return undefined;
  if (rawOutput.includes("[Image attached for vision:")) return undefined;

  const fanoutHits = rawOutput.match(new RegExp(FANOUT_SECTION_RE.source, "gm"));
  if (fanoutHits && fanoutHits.length > 1) return undefined;

  const showing = rawOutput.match(SHOWING_LINES_RE);
  if (showing) {
    const start = Number(showing[1]);
    const end = Number(showing[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && start > 0 && end >= start) {
      return { start, end };
    }
  }

  let first: number | undefined;
  let last: number | undefined;
  for (const line of rawOutput.split("\n")) {
    const match = line.match(NUMBERED_LINE_RE);
    if (!match) continue;
    const n = Number(match[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (first === undefined) first = n;
    last = n;
  }
  if (first !== undefined && last !== undefined) {
    return { start: first, end: last };
  }
  return undefined;
}

/**
 * Prefer evidence from the tool result.
 * Args are only a provisional estimate while the call is still in flight.
 * When `rawOutput` is present but yields no range, return undefined (path-only).
 */
export function resolveReadLineRange(input: {
  args?: Record<string, unknown>;
  rawOutput?: string;
  /** True while the tool is still running (no result yet). */
  provisional?: boolean;
}): ReadLineRange | undefined {
  if (typeof input.rawOutput === "string") {
    return extractActualReadLineRange(input.rawOutput);
  }
  if (input.provisional && input.args) {
    return extractRequestedReadLineRange(input.args);
  }
  return undefined;
}
