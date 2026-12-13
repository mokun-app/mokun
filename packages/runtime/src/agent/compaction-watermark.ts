import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";

export type CompactionDecision = "dropped" | { summarized: string } | "verbatim";
export type WatermarkDecision = CompactionDecision;

function fnv1a64(content: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(content, "utf8")) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16);
}

export function messageIdentity(message: ProviderMessage): string {
  const content =
    typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? "");
  const toolCalls =
    "tool_calls" in message && message.tool_calls ? JSON.stringify(message.tool_calls) : "";
  const toolCallId =
    "tool_call_id" in message && message.tool_call_id ? String(message.tool_call_id) : "";
  const reasoning = message.reasoning_content ?? "";
  return `${message.role}|${fnv1a64(`${content}|${toolCalls}|${toolCallId}|${reasoning}`)}`;
}

/**
 * Sticky compaction decisions keyed by index into the caller's untrimmed history.
 * Replays the exact summary string on later trims so the rendered token prefix
 * stays byte-stable across agent-loop iterations (KV cache friendly).
 */
export class CompactionWatermark {
  private decisions = new Map<number, CompactionDecision>();
  private identities = new Map<number, string>();

  validate(messages: ProviderMessage[]): void {
    for (const [index, identity] of this.identities) {
      if (index >= messages.length || messageIdentity(messages[index]!) !== identity) {
        this.decisions.clear();
        this.identities.clear();
        return;
      }
    }
  }

  reset(): void {
    this.decisions.clear();
    this.identities.clear();
  }

  decisionAt(index: number): CompactionDecision | undefined {
    return this.decisions.get(index);
  }

  recordSummary(summary: string, index: number, original: ProviderMessage): void {
    this.decisions.set(index, { summarized: summary });
    this.identities.set(index, messageIdentity(original));
  }

  recordDrop(index: number, original: ProviderMessage): void {
    this.decisions.set(index, "dropped");
    this.identities.set(index, messageIdentity(original));
  }

  /** Verbatim sends are never upgraded to summarized later. */
  recordVerbatim(index: number, original: ProviderMessage): void {
    if (this.decisions.has(index)) return;
    this.decisions.set(index, "verbatim");
    this.identities.set(index, messageIdentity(original));
  }

  decisionsForRange(startInclusive: number, endExclusive: number): WatermarkDecision[] {
    const decisions: WatermarkDecision[] = [];
    for (let index = startInclusive; index < endExclusive; index++) {
      decisions.push(this.decisions.get(index) ?? "verbatim");
    }
    return decisions;
  }

  /** Fingerprint of a compaction region for reuse without a second LLM call. */
  static regionFingerprint(
    messages: ProviderMessage[],
    startInclusive: number,
    endExclusive: number
  ): string {
    const parts: string[] = [];
    for (let i = startInclusive; i < endExclusive; i++) {
      parts.push(messageIdentity(messages[i]!));
    }
    return fnv1a64(parts.join("\n"));
  }
}

export interface StickyCompactionSummary {
  regionFingerprint: string;
  summary: string;
}
