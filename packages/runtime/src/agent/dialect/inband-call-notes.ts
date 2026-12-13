/**
 * Repairs a dialect made while reading an in-band call, handed to the airlock.
 *
 * An in-band call reaches the tool executor as plain JSON arguments, so the
 * airlock's wire normalizer cannot see that the dialect already repaired it
 * (e.g. concatenated a repeated array parameter). Without this hand-off that
 * repair would be silent. Entries are keyed by the call id the extraction
 * minted (unique per process), so this is a per-call annotation rather than
 * session state. It is bounded, because a parsed call that never executes
 * (a superseded extraction, a cancelled turn) is never read.
 */

const MAX_ENTRIES = 256; // @provenance cap
const notesByCallId = new Map<string, readonly string[]>();

export function recordInbandCallNotes(callId: string, notes: readonly string[]): void {
  if (notes.length === 0) return;
  notesByCallId.delete(callId);
  notesByCallId.set(callId, [...notes]);
  while (notesByCallId.size > MAX_ENTRIES) {
    const oldest = notesByCallId.keys().next().value;
    if (oldest === undefined) break;
    notesByCallId.delete(oldest);
  }
}

/** The dialect's normalization notes for an in-band call, empty for every other call. */
export function inbandCallNotes(callId: string): readonly string[] {
  return notesByCallId.get(callId) ?? [];
}
