import { toolResultScale } from "../../utils/tool-call-context.js";

import { truncate } from "../../utils/text-utils.js";
/**
 * Characters a multi-file read returns in all, at the default window and scaled
 * to the live one like every result. One file is windowed by lines and 50 KB;
 * five of them stacked reached 129k characters in one result.
 * @provenance design
 */
const READ_FANOUT_BASE_CHARS = 32_000;

/**
 * Files one `paths` read opens; the airlock reports the rest as not read.
 * @provenance cap
 */
export const WORKSPACE_READ_MAX_PATHS = 5;

/** The total a `paths` read may return: the call's `max_chars`, else the scaled default. */
export function readFanoutBudget(maxChars: number | undefined): number {
  return maxChars ?? Math.round(READ_FANOUT_BASE_CHARS * toolResultScale());
}

/** A `max_chars` argument as a usable limit; anything else leaves the read uncapped. */
export function readCharLimit(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : undefined;
}

/**
 * The read cut at a line boundary within `maxChars`, with a note saying how
 * much was cut and how to read the rest. A result within the limit, or a read
 * without one, is returned as it is.
 */
export function capReadResult(content: string, maxChars: number | undefined): string {
  if (maxChars === undefined || content.length <= maxChars) return content;
  const head = truncate(content, maxChars, "");
  const lineEnd = head.lastIndexOf("\n");
  const kept = lineEnd > 0 ? head.slice(0, lineEnd) : head;
  return `${kept}\n[… cut at ${kept.length.toLocaleString()} of ${content.length.toLocaleString()} chars (max_chars); read on with \`offset\` and \`limit\`, or raise \`max_chars\`]`;
}
