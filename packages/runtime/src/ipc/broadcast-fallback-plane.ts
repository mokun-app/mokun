/**
 * Broadcast-Fallback Plane — counters + rate-limited logs for full `state`
 * snapshots when the patch path cannot apply.
 *
 * Classification lives next to `lightweightPatch` (same field contract). This
 * module owns visibility so silent full-resync regressions stay measurable.
 */
export type FullStateFallbackReason =
  | "no_previous"
  | "unpatchable_field"
  | "messages_delta_unsafe"
  | "patch_over_budget"
  | "unknown";

export interface FullStateFallbackDiagnosis {
  reason: FullStateFallbackReason;
  /** First changed field when reason is unpatchable_field. */
  field?: string;
  /** Every changed field in snapshot order; `field` is its first entry. */
  fields?: string[];
  detail?: string;
}

export interface BroadcastFallbackSnapshot {
  fullStateBroadcasts: number;
  byReason: Record<string, number>;
  lastReason?: FullStateFallbackReason;
  lastField?: string;
  lastAt?: number;
}

const LOG_INTERVAL_MS = 10_000; // @provenance design throttles the fallback log to one line per interval

export class BroadcastFallbackPlane {
  private fullStateBroadcasts = 0;
  private byReason = new Map<string, number>();
  private lastReason: FullStateFallbackReason | undefined;
  private lastField: string | undefined;
  private lastAt: number | undefined;
  private lastLogAt = 0;

  note(diagnosis: FullStateFallbackDiagnosis): void {
    this.fullStateBroadcasts += 1;
    const fields = diagnosis.fields ?? (diagnosis.field ? [diagnosis.field] : []);
    const keys =
      fields.length > 0
        ? fields.map((field) => `${diagnosis.reason}:${field}`)
        : [diagnosis.reason];
    for (const key of keys) this.byReason.set(key, (this.byReason.get(key) ?? 0) + 1);
    this.lastReason = diagnosis.reason;
    this.lastField = diagnosis.field;
    this.lastAt = Date.now();

    const now = this.lastAt;
    if (now - this.lastLogAt < LOG_INTERVAL_MS) return;
    this.lastLogAt = now;
    const extras = [
      diagnosis.field ? `field=${diagnosis.field}` : null,
      fields.length > 1 ? `fields=${fields.join(",")}` : null,
      diagnosis.detail ?? null,
      `total=${this.fullStateBroadcasts}`
    ]
      .filter(Boolean)
      .join(" ");
    console.warn(`[ipc-broadcast] full state fallback reason=${diagnosis.reason} ${extras}`.trim());
  }

  snapshot(): BroadcastFallbackSnapshot {
    const byReason: Record<string, number> = {};
    for (const [key, value] of this.byReason) byReason[key] = value;
    return {
      fullStateBroadcasts: this.fullStateBroadcasts,
      byReason,
      ...(this.lastReason !== undefined ? { lastReason: this.lastReason } : {}),
      ...(this.lastField !== undefined ? { lastField: this.lastField } : {}),
      ...(this.lastAt !== undefined ? { lastAt: this.lastAt } : {})
    };
  }

  reset(): void {
    this.fullStateBroadcasts = 0;
    this.byReason.clear();
    this.lastReason = undefined;
    this.lastField = undefined;
    this.lastAt = undefined;
    this.lastLogAt = 0;
  }
}

/** Process-wide plane — one broadcaster identity per runtime. */
export const broadcastFallbackPlane = new BroadcastFallbackPlane();
