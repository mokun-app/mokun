/**
 * Soak instrumentation for runtime-side channel-markup stripping.
 *
 * `streamingText` is broadcast raw, so the client keeps its own stripper and
 * stripping twice is idempotent. This module answers whether that copy is still
 * needed: after the runtime has stripped, does anything channel-shaped still
 * reach the client? Every occurrence is appended to the workspace soak log; an
 * empty log across varied chats — including a Harmony/channel model such as
 * gpt-oss — means the client-side stripper is redundant.
 *
 * Runs **by default** — a soak nobody remembers to switch on measures nothing.
 * It costs one regex per streaming flush and writes only when something is
 * actually wrong, so the quiet case is free.
 *
 * Log location: `evidence-diff.log` in the project state dir (outside the project)
 * Opt out with: `MOKUN_CHANNEL_SOAK=off`
 */

import { appendEvidenceDiffLine } from "../evidence/diff-recorder.js";

/**
 * Anything channel-shaped that must NOT survive `stripChannelMarkupForDisplay`.
 * Deliberately broader than the stripper's own patterns: the point is to catch
 * variants the stripper does not know yet, not to restate what it handles.
 */
const CHANNEL_RESIDUE_RE = /<\|?channel\|?>|<\/channel>|<\|(?:message|end)\|>|<\/?message>/i;

export function hasChannelResidue(text: string): boolean {
  return CHANNEL_RESIDUE_RE.test(text);
}

/** Short, log-safe excerpt around the first residue hit. */
export function residueExcerpt(text: string, radius = 60): string {
  const match = CHANNEL_RESIDUE_RE.exec(text);
  if (!match || match.index === undefined) return "";
  const start = Math.max(0, match.index - radius);
  const end = Math.min(text.length, match.index + match[0].length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`.replace(
    /\s+/g,
    " "
  );
}

/**
 * Record that stripped output still contains channel markup — i.e. the runtime
 * stripper is incomplete and the client copy is still doing real work.
 *
 * Never throws in `log` mode and never blocks the stream; `field` says which
 * broadcast channel it came from so the log points at the right code path.
 */
export function channelSoakEnabled(): boolean {
  return process.env.MOKUN_CHANNEL_SOAK !== "off";
}

/**
 * Per-process write cap. A model stuck emitting an unknown token would append on
 * every streaming flush — a few dozen lines prove the point, a runaway file does
 * not. Resets on restart, which is the right granularity for a soak.
 * @provenance cap
 */
const MAX_RESIDUE_LINES = 50;
let residueLinesWritten = 0;

/** Test seam — the cap is per process, so a suite must be able to reset it. */
export function resetChannelSoakCounter(): void {
  residueLinesWritten = 0;
}

export async function recordChannelResidue(
  workspaceRoot: string,
  field: "streamingText" | "streamingReasoning",
  stripped: string
): Promise<void> {
  if (!channelSoakEnabled()) return;
  if (!hasChannelResidue(stripped)) return;
  if (residueLinesWritten >= MAX_RESIDUE_LINES) return;
  residueLinesWritten += 1;
  const capNote =
    residueLinesWritten === MAX_RESIDUE_LINES ? " (cap reached — further hits suppressed)" : "";
  await appendEvidenceDiffLine(
    workspaceRoot,
    `[channel-markup-soak] ${field} still contains channel markup after runtime stripping: ` +
      `"${residueExcerpt(stripped)}"${capNote}`
  );
}
