import type { ComposerQueueState } from "../contracts/agent-state.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { ToolCallRecord } from "../agent/tool-call-record.js";
import { projectToolCallRecordsLight } from "./tool-call-records-wire.js";

/**
 * Keeps JSON-equivalent derived snapshot values referentially stable.
 *
 * `lightweightPatch` compares non-live snapshot fields by reference, so each
 * derived field must reuse its prior value when its wire representation is
 * unchanged. Callers keep one instance for the snapshot-producing lifetime.
 */
export class SnapshotIdentityCache {
  private readonly entries = new Map<string, { key: string; value: unknown }>();

  stable<T>(field: string, value: T): T {
    const cached = this.entries.get(field);
    // A repeated reference serializes to the same key: skip the stringify.
    // Callers whose derivation is itself reference-memoized (the conversation
    // outline) hand back the same object on every unchanged snapshot.
    if (cached && cached.value === value) return cached.value as T;
    const key = JSON.stringify(value ?? null);
    if (cached && cached.key === key) return cached.value as T;
    this.entries.set(field, { key, value });
    return value;
  }
}

/** Identity-stable light toolCallRecords while the store array is unchanged. */
export class ToolCallRecordsWireCache {
  private lastSource: readonly ToolCallRecord[] | null = null;
  private lastProjected: ToolCallRecord[] | null = null;

  project(records: readonly ToolCallRecord[]): ToolCallRecord[] {
    if (this.lastProjected && this.lastSource === records) return this.lastProjected;
    const projected = projectToolCallRecordsLight(records);
    this.lastSource = records;
    this.lastProjected = projected;
    return projected;
  }
}

/**
 * A list on the wire without one runtime-only field (`untrustedInput`: the
 * outside content a submit declared — the ledger reads it, no client does).
 * A list that never carries the field comes back as itself; one that does keeps
 * its identity while the source list stays, and a stripped item is reused while
 * its source item is, so the patch differ sees no change.
 */
export class OmitFieldWireCache<T extends object, K extends keyof T> {
  private readonly stripped = new WeakMap<T, Omit<T, K>>();
  private lastSource: T[] | null = null;
  private lastProjected: T[] | null = null;

  constructor(private readonly field: K) {}

  project(items: T[]): T[] {
    if (this.lastProjected && this.lastSource === items) return this.lastProjected;
    const projected = items.some((item) => this.field in item)
      ? items.map((item) => this.strip(item))
      : items;
    this.lastSource = items;
    this.lastProjected = projected;
    return projected;
  }

  private strip(item: T): T {
    if (!(this.field in item)) return item;
    let copy = this.stripped.get(item);
    if (!copy) {
      const { [this.field]: _omitted, ...rest } = item;
      copy = rest;
      this.stripped.set(item, copy);
    }
    return copy as T;
  }
}

/**
 * The identity caches of one snapshot producer. Each IPC server (the window's,
 * the phone's) owns its own: they may show different chats, and a cache shared
 * between them would hand every snapshot a fresh reference on each broadcast.
 */
export class SnapshotWireCaches {
  readonly identity = new SnapshotIdentityCache();
  readonly toolCallRecords = new ToolCallRecordsWireCache();
  readonly untrusted = {
    messages: new OmitFieldWireCache<StoreMessage, "untrustedInput">("untrustedInput"),
    composerQueue: new OmitFieldWireCache<ComposerQueueState, "untrustedInput">("untrustedInput")
  };
}
