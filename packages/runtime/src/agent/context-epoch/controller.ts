/**
 * Session-scoped Context Epoch controller.
 *
 * Owns `{ epochId, baseline, snapshot }` in memory; persist via
 * {@link toPersistedState} / {@link hydrateFromPersisted} (session JSON).
 * Admits ContextUpdateNotices through a history sink that must use
 * `addSystemNoticeOnce` (control wrap, **no** per-submit canary).
 *
 * **Admit boundary:** once per composer submit from `send-composer-orchestrator`,
 * after user/history settlement and before `orchestrator.execute()`, and once
 * after a structural compaction (`restateSessionContextOf`), which removed the
 * notices. Mid-loop date flips are deferred to the next submit.
 *
 * **Baseline delivery (choice B):** EpochBaseline is a **section pack** merged
 * inside `buildSystemPrompt`, not a wholesale msg0 replacement.
 * Distinct from history-compaction model-bridge "epochs".
 */

import { randomUUID } from "node:crypto";
import type { ContextSourceRegistry } from "./registry.js";
import type { HistoryNoticeOrigin } from "../context-breakdown.js";
import {
  CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
  isPersistedContextEpoch,
  type ContextOpening,
  type PersistedContextEpoch
} from "../../sessions/context-epoch-persist.js";
import {
  createEmptyContextSnapshot,
  initializeContextEpoch,
  pickSnapshot,
  reconcileContextEpoch,
  replaceContextEpoch
} from "./reconcile.js";
import type { ContextSnapshot } from "./types.js";

export interface ContextUpdateSink {
  /** Durable history notice — must not plant a per-submit canary. */
  addSystemNoticeOnce(
    content: string,
    options?: { latestOnly?: boolean; origin?: HistoryNoticeOrigin }
  ): boolean;
}

export type AdmitAtBoundaryResult =
  | {
      tag: "Unchanged";
      epochId: string;
      baseline: string;
      noticeAppended: false;
    }
  | {
      tag: "Updated";
      epochId: string;
      baseline: string;
      noticeAppended: boolean;
      notices: string[];
    }
  | {
      tag: "ReplacementReady";
      epochId: string;
      baseline: string;
      noticeAppended: boolean;
    }
  | {
      tag: "InitializationBlocked" | "ReplacementBlocked";
      missingKeys: string[];
      baseline: string;
      noticeAppended: false;
    };

export class ContextEpochController {
  private epochId: string | null = null;
  private baseline = "";
  private snapshot: ContextSnapshot = createEmptyContextSnapshot();
  /**
   * The sources whose value stands in the baseline text. Kept with the epoch, not
   * read from the registry: a stored baseline may carry a source that is told in
   * history today.
   */
  private baselineKeys: ReadonlySet<string> = new Set();
  private replacePending = false;
  private initialized = false;
  /** History may still hold some of the notices about to be told again. */
  private restating = false;
  private opening: ContextOpening | null = null;
  /** The opening came with a stored conversation this history was seeded from. */
  private restored = false;

  constructor(
    private readonly registry: ContextSourceRegistry,
    private readonly createEpochId: () => string = () => `ctx-epoch-${randomUUID().slice(0, 8)}`
  ) {}

  getEpochId(): string | null {
    return this.epochId;
  }

  /** Immutable ambient baseline string for the current Context Epoch. */
  getBaseline(): string {
    return this.baseline;
  }

  /**
   * Ambient sections to merge into `buildSystemPrompt` (choice B).
   * Empty until sources contribute baseline text.
   */
  getAmbientBaselineSections(): string {
    return this.baseline;
  }

  /** What a history built from a stored conversation has to begin with. */
  getOpeningNotices(): readonly string[] {
    return this.opening?.notices ?? [];
  }

  getSnapshot(): ContextSnapshot {
    return this.snapshot;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  /** Compaction / explicit reset — applied on the next admit boundary. */
  requestEpochReplace(): void {
    this.replacePending = true;
  }

  /**
   * The conversation was cut: notices may be gone from it, so the next admit
   * tells every history value again (one still present verbatim is skipped).
   */
  restateHistoryValues(): void {
    this.snapshot = pickSnapshot(this.snapshot, this.baselineKeys);
    this.restating = true;
  }

  /** Drop in-memory epoch state (session switch / truncate). */
  reset(): void {
    this.epochId = null;
    this.baseline = "";
    this.snapshot = createEmptyContextSnapshot();
    this.baselineKeys = new Set();
    this.replacePending = false;
    this.initialized = false;
    this.restating = false;
    this.opening = null;
    this.restored = false;
  }

  /** Serialize for session JSON. Null when no epoch has been admitted yet. */
  toPersistedState(): PersistedContextEpoch | null {
    if (!this.initialized || !this.epochId) return null;
    return {
      schemaVersion: CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
      epochId: this.epochId,
      baseline: this.baseline,
      snapshot: pickSnapshot(this.snapshot, this.baselineKeys),
      ...(this.replacePending ? { replacePending: true } : {}),
      ...(this.opening ? { opening: this.opening } : {})
    };
  }

  /**
   * Rehydrate after session restore. Returns false if the payload is invalid.
   * Empty baseline with a non-empty snapshot forces replace on next admit —
   * do not invent baseline text from snapshot values.
   */
  hydrateFromPersisted(value: unknown): boolean {
    if (!isPersistedContextEpoch(value)) return false;
    this.epochId = value.epochId;
    this.baseline = value.baseline;
    this.opening = value.opening ?? null;
    this.restored = this.opening !== null;
    this.snapshot = { values: { ...this.opening?.values, ...value.snapshot.values } };
    this.baselineKeys = new Set(Object.keys(value.snapshot.values));
    const baselineMissing = !value.baseline.trim();
    const hasSnapshotValues = Object.keys(value.snapshot.values).length > 0;
    this.replacePending = Boolean(value.replacePending) || (baselineMissing && hasSnapshotValues);
    this.initialized = true;
    return true;
  }

  async ensureInitialized(): Promise<AdmitAtBoundaryResult> {
    if (this.initialized && this.epochId) {
      return {
        tag: "Unchanged",
        epochId: this.epochId,
        baseline: this.baseline,
        noticeAppended: false
      };
    }
    const result = await initializeContextEpoch(this.registry);
    if (result.tag === "InitializationBlocked") {
      return {
        tag: "InitializationBlocked",
        missingKeys: result.missingKeys,
        baseline: this.baseline,
        noticeAppended: false
      };
    }
    this.epochId = this.createEpochId();
    this.baseline = result.baseline;
    this.snapshot = result.snapshot;
    this.baselineKeys = new Set(Object.keys(result.snapshot.values));
    this.initialized = true;
    this.replacePending = false;
    return {
      tag: "Unchanged",
      epochId: this.epochId,
      baseline: this.baseline,
      noticeAppended: false
    };
  }

  /** Opens the requested new epoch; the blocked result when a required source is missing. */
  private async replaceEpoch(): Promise<AdmitAtBoundaryResult | null> {
    const replaced = await replaceContextEpoch(this.registry, {
      baseline: this.baseline,
      snapshot: this.snapshot
    });
    if (replaced.tag === "ReplacementBlocked") {
      return {
        tag: "ReplacementBlocked",
        missingKeys: replaced.missingKeys,
        baseline: this.baseline,
        noticeAppended: false
      };
    }
    this.epochId = this.createEpochId();
    this.baseline = replaced.baseline;
    this.snapshot = replaced.snapshot;
    this.baselineKeys = new Set(Object.keys(replaced.snapshot.values));
    this.replacePending = false;
    this.restating = true;
    return null;
  }

  /** Names the writer of the restored notices; one the history does not hold is told now. */
  private claimOpening(sink: ContextUpdateSink): void {
    this.restored = false;
    for (const notice of this.getOpeningNotices()) {
      sink.addSystemNoticeOnce(notice, { origin: "session_context" });
    }
  }

  private openingOf(notices: string[]): ContextOpening {
    const told = Object.entries(this.snapshot.values).filter(
      ([key]) => !this.baselineKeys.has(key)
    );
    return { notices, values: Object.fromEntries(told) };
  }

  /**
   * Safe Provider-Turn Boundary: initialize / replace, then reconcile once, so
   * history sources are told on the same boundary as the baseline. Appends at
   * most one shared notice and one that belongs to this chat.
   */
  async admitAtBoundary(sink: ContextUpdateSink): Promise<AdmitAtBoundaryResult> {
    const replacing = this.replacePending;
    if (this.restored) this.claimOpening(sink);
    if (!this.initialized) {
      const init = await this.ensureInitialized();
      if (init.tag === "InitializationBlocked") return init;
    } else if (replacing) {
      const blocked = await this.replaceEpoch();
      if (blocked) return blocked;
    }

    const reconciled = await reconcileContextEpoch(this.registry, this.snapshot, {
      baseline: this.baseline
    });
    this.snapshot = reconciled.snapshot;
    // A reconciled notice is a delta against the admitted snapshot, never an
    // unchanged restatement: only an identical latest system message is a repeat.
    const latestOnly = !this.restating;
    this.restating = false;
    const notices = reconciled.tag === "Updated" ? reconciled.notices : [];
    if (!this.opening && notices.length > 0) this.opening = this.openingOf(notices);
    let noticeAppended = false;
    for (const notice of notices) {
      const added = sink.addSystemNoticeOnce(notice, { latestOnly, origin: "session_context" });
      noticeAppended ||= added;
    }

    const epoch = { epochId: this.epochId!, baseline: this.baseline };
    if (replacing) return { tag: "ReplacementReady", ...epoch, noticeAppended };
    if (notices.length === 0) return { tag: "Unchanged", ...epoch, noticeAppended: false };
    return { tag: "Updated", ...epoch, noticeAppended, notices };
  }
}

export function createContextEpochController(
  registry: ContextSourceRegistry,
  createEpochId?: () => string
): ContextEpochController {
  return createEpochId
    ? new ContextEpochController(registry, createEpochId)
    : new ContextEpochController(registry);
}
