/**
 * Append-only enforcement for the request prefix.
 *
 * llama.cpp / LM Studio reuse the KV cache only for an unchanged *byte* prefix.
 * Epoch gating in `resolveOptimizationCheckpoint` decides how often the
 * *unfrozen tail* may gain new stubs; already-served slots stay byte-identical
 * (monotonic replacements + served-prefix freeze). This log is the pin net for
 * anything that still tries to rewrite message *i* in place — an extension, a
 * prune regression, an attachment re-render, a steering re-wrap — which would
 * otherwise diverge the prefix and throw away every cached token after it.
 *
 * This log records the bytes actually sent per message. On the next build it
 * finds the longest stable prefix and *pins* any message below that boundary
 * back to what the provider already saw. Divergence above the boundary is
 * normal (the tail grows every turn); divergence below it is a cache-destroying
 * rewrite, and pinning turns it into a no-op.
 *
 * Two things it deliberately does NOT do:
 *
 * - It does not pin across a structural rewrite. Compaction and retention
 *   renumber the history, so the old snapshots describe messages that no longer
 *   exist; the log resets instead of pinning garbage.
 * - It does not hide the event. Every pin is reported, because a plane that
 *   silently repairs the same rewrite forever is how the underlying bug
 *   survives.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

export interface PrefixDivergence {
  /** Index of the first message whose bytes changed below the sent boundary. */
  index: number;
  /** How many messages were pinned back to their sent bytes. */
  pinnedCount: number;
  /** Messages that had been sent at that point — the cache at risk. */
  sentCount: number;
}

export interface PrefixPinResult {
  messages: ProviderMessage[];
  divergence: PrefixDivergence | undefined;
}

/**
 * Every field a provider may serialize. Role and content are the obvious
 * ones; the tool fields matter just as much because a rewritten `tool_calls`
 * array changes the rendered prompt exactly like a rewritten string would.
 */
export interface WireSnapshot {
  role: string;
  content: unknown;
  toolCalls: unknown;
  toolCallId: unknown;
  name: unknown;
  reasoning: unknown;
}

/**
 * Copy of the serialized shape of a value. Strings are immutable and shared
 * with the live message, so the snapshot costs no second copy of a large body;
 * objects are copied so an in-place mutation of the live message is still seen.
 * `undefined` members vanish the way JSON drops them.
 */
function snapshotWireValue(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(snapshotWireValue);
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const member = (value as Record<string, unknown>)[key];
    if (member !== undefined) copy[key] = snapshotWireValue(member);
  }
  return copy;
}

/** Key order counts: it changes the serialized bytes just like a changed value. */
function sameWireValue(live: unknown, snap: unknown): boolean {
  const current = live ?? null;
  if (current === snap) return true;
  if (typeof current !== "object" || typeof snap !== "object" || snap === null) return false;
  if (Array.isArray(current) || Array.isArray(snap)) {
    if (!Array.isArray(current) || !Array.isArray(snap) || current.length !== snap.length) {
      return false;
    }
    return current.every((member, index) => sameWireValue(member, snap[index]));
  }
  const liveRecord = current as Record<string, unknown>;
  const liveKeys = Object.keys(liveRecord).filter((key) => liveRecord[key] !== undefined);
  const snapKeys = Object.keys(snap);
  if (liveKeys.length !== snapKeys.length) return false;
  return liveKeys.every(
    (key, index) =>
      key === snapKeys[index] &&
      sameWireValue(liveRecord[key], (snap as Record<string, unknown>)[key])
  );
}

/** The field catalogue shared with `renderMessage` (prefix-reuse.ts). */
export function wireSnapshot(message: ProviderMessage): WireSnapshot {
  return {
    role: message.role,
    content: snapshotWireValue(message.content),
    toolCalls: snapshotWireValue(message.tool_calls),
    toolCallId: snapshotWireValue(message.tool_call_id),
    name: snapshotWireValue(message.name),
    reasoning: snapshotWireValue(message.reasoning_content)
  };
}

function matchesWireSnapshot(message: ProviderMessage, wire: WireSnapshot): boolean {
  return (
    message.role === wire.role &&
    sameWireValue(message.content, wire.content) &&
    sameWireValue(message.tool_calls, wire.toolCalls) &&
    sameWireValue(message.tool_call_id, wire.toolCallId) &&
    sameWireValue(message.name, wire.name) &&
    sameWireValue(message.reasoning_content, wire.reasoning)
  );
}

export class PrefixStabilityLog {
  /** Wire snapshot + verbatim message for everything already sent, in order. */
  private sent: Array<{ wire: WireSnapshot; message: ProviderMessage }> = [];
  private structureVersion = "";

  get sentCount(): number {
    return this.sent.length;
  }

  /**
   * Note a structural rewrite (compaction, retention, session restore). The log
   * drops its history: the indices it holds no longer describe the same turns.
   */
  reset(structureVersion: string): void {
    this.sent = [];
    this.structureVersion = structureVersion;
  }

  /**
   * Restore already-sent bytes for any message that changed below the sent
   * boundary. Returns the messages to send plus the divergence that was
   * repaired, if any.
   */
  pin(messages: readonly ProviderMessage[], structureVersion: string): PrefixPinResult {
    if (structureVersion !== this.structureVersion) {
      this.reset(structureVersion);
      return { messages: [...messages], divergence: undefined };
    }
    const bound = Math.min(this.sent.length, messages.length);
    let firstDiverged = -1;
    let pinnedCount = 0;
    const out = [...messages];
    for (let i = 0; i < bound; i++) {
      const entry = this.sent[i]!;
      if (matchesWireSnapshot(messages[i]!, entry.wire)) continue;
      if (firstDiverged === -1) firstDiverged = i;
      out[i] = entry.message;
      pinnedCount++;
    }
    if (firstDiverged === -1) return { messages: out, divergence: undefined };
    return {
      messages: out,
      divergence: { index: firstDiverged, pinnedCount, sentCount: this.sent.length }
    };
  }

  /**
   * Record what actually went on the wire. Call after the request is built —
   * only then is the prefix a commitment the provider's cache depends on.
   *
   * A shorter list than last time means the tail went away (a popped turn,
   * an aborted retry); the log shrinks with it so the next pin does not
   * resurrect messages that are gone.
   */
  recordSent(messages: readonly ProviderMessage[], structureVersion: string): void {
    if (structureVersion !== this.structureVersion) this.reset(structureVersion);
    if (messages.length < this.sent.length) this.sent.length = messages.length;
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i]!;
      const known = this.sent[i];
      if (known?.message === message && matchesWireSnapshot(message, known.wire)) continue;
      const entry = { wire: wireSnapshot(message), message };
      // Above the pin boundary the tail legitimately changes between builds.
      if (known) this.sent[i] = entry;
      else this.sent.push(entry);
    }
  }
}
