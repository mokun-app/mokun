/**
 * Offered-surface fidelity — one plane for "the model may only call what we
 * offered, and what we offered must stay callable for the rest of the session
 * while it remains executable."
 *
 * Class this retires: mid-submit `replaceTools` / monotonic cap / pin-reorder
 * drops a previously offered tool → model re-calls it → an unknown-name retry
 * loop that never joined the narrated-missing / tool_failure refresh path.
 *
 * Cross-submit sibling (same plane, different symptom): a warm follow-up that
 * only pin-reorders an identical tool *set* still rewrites the wire tool block
 * (order-sensitive bytes at the FRONT of the prefix) and zeros the KV cache.
 * `replaceTools` no-ops on an unchanged schema fingerprint; warm speculative
 * prepares keep session order (see `prepare-tools.ts`).
 *
 * Two invariants:
 * 1. Never drop a previously offered name that is still in the capability pool
 *    (monotonic keep in `prepare-tools`).
 * 2. A call whose name is known in the capability pool but absent from the live
 *    snapshot is a *surface miss*, not a hallucination — same recovery family as
 *    narrated-missing / tool_failure (`partitionToolSnapshotMisses`). A true
 *    unknown name is executed like any call: the executor answers it with a
 *    "not available" tool result and record-results joins the same refresh.
 *
 * Compaction is the sanctioned shrink: it filters unused MCP names out of the
 * offered list in original order instead of clearing it (a full clear made the
 * next prepare a cold pin-reorder).
 */

export type ToolSnapshotMissPartition = {
  /** Capability-pool names the model called but the live snapshot omitted. */
  knownMisses: string[];
  /** Names that are not executable anywhere on this host. */
  unknownMisses: string[];
};

/**
 * Split snapshot-missing tool calls into restoreable surface misses vs true
 * unknown names. `capabilityNames` is the full executable pool (typically
 * `subAgentTools`), not the trimmed router snapshot.
 */
export function partitionToolSnapshotMisses(
  calledNames: readonly string[],
  isInSnapshot: (name: string) => boolean,
  capabilityNames: ReadonlySet<string>
): ToolSnapshotMissPartition {
  const known = new Set<string>();
  const unknown = new Set<string>();
  for (const raw of calledNames) {
    const name = raw.trim();
    if (!name || isInSnapshot(name)) continue;
    if (capabilityNames.has(name)) known.add(name);
    else unknown.add(name);
  }
  return { knownMisses: [...known], unknownMisses: [...unknown] };
}
