/**
 * Session-scoped Context Epoch controller.
 *
 * Owns `{ epochId, baseline, snapshot }` in memory; persist via
 * {@link toPersistedState} / {@link hydrateFromPersisted} (session JSON).
 * Admits ContextUpdateNotices through a history sink that must use
 * `addSystemNoticeOnce` (control wrap, **no** per-submit canary).
 *
 * **Admit boundary:** called once per composer submit from
 * `send-composer-orchestrator`, after user/history settlement and before
 * `orchestrator.execute()`. Mid-loop date flips are deferred; if a later
 * phase needs per-provider-turn admit, move the single call into
 * `runAssembleRequestPhase` — do not add a second reconcile site.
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
  type PersistedContextEpoch
} from "./persist.js";
import {
  createEmptyContextSnapshot,
  initializeContextEpoch,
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
      notice: string;
    }
  | {
      tag: "ReplacementReady";
      epochId: string;
      baseline: string;
      noticeAppended: false;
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
  private replacePending = false;
  private initialized = false;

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

  /** Drop in-memory epoch state (session switch / truncate). */
  reset(): void {
    this.epochId = null;
    this.baseline = "";
    this.snapshot = createEmptyContextSnapshot();
    this.replacePending = false;
    this.initialized = false;
  }

  /** Serialize for session JSON. Null when no epoch has been admitted yet. */
  toPersistedState(): PersistedContextEpoch | null {
    if (!this.initialized || !this.epochId) return null;
    return {
      schemaVersion: CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION,
      epochId: this.epochId,
      baseline: this.baseline,
      snapshot: { values: { ...this.snapshot.values } },
      ...(this.replacePending ? { replacePending: true } : {})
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
    this.snapshot = { values: { ...value.snapshot.values } };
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
    this.initialized = true;
    this.replacePending = false;
    return {
      tag: "Unchanged",
      epochId: this.epochId,
      baseline: this.baseline,
      noticeAppended: false
    };
  }

  /**
   * Safe Provider-Turn Boundary: initialize / replace / reconcile once.
   * At most one ContextUpdateNotice is appended.
   */
  async admitAtBoundary(sink: ContextUpdateSink): Promise<AdmitAtBoundaryResult> {
    if (this.replacePending) {
      if (!this.initialized) {
        const init = await this.ensureInitialized();
        if (init.tag === "InitializationBlocked") return init;
        this.replacePending = false;
        return {
          tag: "ReplacementReady",
          epochId: this.epochId!,
          baseline: this.baseline,
          noticeAppended: false
        };
      }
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
      this.replacePending = false;
      return {
        tag: "ReplacementReady",
        epochId: this.epochId,
        baseline: this.baseline,
        noticeAppended: false
      };
    }

    if (!this.initialized) {
      const init = await this.ensureInitialized();
      if (init.tag === "InitializationBlocked") return init;
      // Fall through to reconcile so history-placement sources (date/mode)
      // admit on the same boundary as first baseline install.
    }

    const reconciled = await reconcileContextEpoch(this.registry, this.snapshot, {
      baseline: this.baseline
    });
    this.snapshot = reconciled.snapshot;

    if (reconciled.tag === "Unchanged") {
      return {
        tag: "Unchanged",
        epochId: this.epochId!,
        baseline: this.baseline,
        noticeAppended: false
      };
    }

    // A reconciled notice is a delta against the admitted snapshot, never an
    // unchanged restatement: only an identical latest system message is a repeat.
    const noticeAppended = sink.addSystemNoticeOnce(reconciled.notice, {
      latestOnly: true,
      origin: "session_context"
    });
    return {
      tag: "Updated",
      epochId: this.epochId!,
      baseline: this.baseline,
      noticeAppended,
      notice: reconciled.notice
    };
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
