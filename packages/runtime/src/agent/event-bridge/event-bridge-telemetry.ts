/**
 * `stream_telemetry` projection for `AgentEventBridge`: prompt / completion
 * counters, throttled tokens-per-second, KV reuse with its serving advisories,
 * and the per-session usage ledger.
 */
import type { AgentStore } from "../store/agent-store.js";
import type { StreamTelemetryAgentEvent } from "../events.js";
import type { ContextBreakdown } from "../context-breakdown.js";
import {
  KvCacheReuseTracker,
  ServingAdvisoryReporter,
  servingAdvisoryNoticePhrase,
  type ServingSnapshot
} from "../../diagnostics/serving-advisor.js";
import { UsageLedger } from "../turn/provider-limits/usage-ledger.js";

/** Serving facts the composition root supplies for advisory evaluation. */
export type ServingContextInputs = Pick<
  ServingSnapshot,
  | "modelId"
  | "modelProfile"
  | "configuredPromptTokens"
  | "discovered"
  | "completionMaxTokens"
  | "modelIdentity"
  | "providerSupport"
>;

/** Minimum gap between tokens-per-second pushes, to avoid excessive re-renders. @provenance design */
const TPS_UPDATE_INTERVAL_MS = 250;

export class StreamTelemetryProjector {
  promptProgress = -1;
  tokensPerSecond: number | undefined;
  private lastTpsUpdate = 0;
  private readonly usageLedger: UsageLedger;
  private readonly kvReuse = new KvCacheReuseTracker();
  private readonly advisoryReporter = new ServingAdvisoryReporter();

  constructor(
    private readonly store: AgentStore,
    private readonly getServingContext: (() => ServingContextInputs | undefined) | undefined,
    sessionsDir: string | null | undefined
  ) {
    this.usageLedger = new UsageLedger(
      sessionsDir === undefined ? {} : { persistDir: sessionsDir }
    );
  }

  /** Reset the live counters at the start of each model turn. */
  resetForTurn(): void {
    this.promptProgress = -1;
    this.tokensPerSecond = undefined;
  }

  apply(telemetryEvent: StreamTelemetryAgentEvent): void {
    if (telemetryEvent.promptProgress !== undefined) {
      this.promptProgress = telemetryEvent.promptProgress;
      this.store.setTelemetry(telemetryEvent.promptProgress, undefined);
    }
    if (telemetryEvent.completionTokensDelta !== undefined) {
      this.store.setTelemetry(undefined, undefined, telemetryEvent.completionTokensDelta);
    }
    if (telemetryEvent.completionTokensTotal !== undefined) {
      this.store.setTelemetry(
        undefined,
        undefined,
        undefined,
        telemetryEvent.completionTokensTotal
      );
    }
    if (telemetryEvent.tokensPerSecond !== undefined) {
      const now = Date.now();
      if (now - this.lastTpsUpdate > TPS_UPDATE_INTERVAL_MS) {
        this.tokensPerSecond = telemetryEvent.tokensPerSecond;
        this.store.setTelemetry(undefined, telemetryEvent.tokensPerSecond);
        this.lastTpsUpdate = now;
      }
    }
    if (telemetryEvent.promptTokens !== undefined) {
      const tokens = telemetryEvent.promptTokens;
      this.store.setState((prev) => ({ ...prev, contextTokens: tokens }));
    }
    if (telemetryEvent.contextBreakdown) {
      const next = telemetryEvent.contextBreakdown;
      this.store.setState((prev) => ({
        ...prev,
        contextBreakdown: withKnownCompactionPoint(next, prev.contextBreakdown)
      }));
    }
    if (telemetryEvent.cacheHitRatio !== undefined) {
      const ratio = telemetryEvent.cacheHitRatio;
      this.store.setState((prev) => ({ ...prev, cacheHitRatio: ratio }));
      this.kvReuse.record(ratio);
      this.evaluateServingAdvisories();
    }
    if (telemetryEvent.taskBudget !== undefined) {
      const taskBudget = telemetryEvent.taskBudget;
      this.store.setState((prev) => ({ ...prev, taskBudget }));
    }
    if (telemetryEvent.usageTurn) {
      const sessionId = this.store.getState().sessionId;
      const submitId = telemetryEvent.usageTurn.submitId ?? "";
      const { agentId, ...usage } = telemetryEvent.usageTurn;
      const usageLedger = this.usageLedger.recordTurn({
        sessionId,
        submitId,
        ...(agentId ? { agentId } : {}),
        usage
      });
      this.store.setState((prev) => ({ ...prev, usageLedger }));
    }
  }

  /**
   * Fold this turn's KV telemetry into the serving snapshot and surface any
   * newly-true advisory. This is the one place where the measured cache ratio,
   * the configured budget, and the model's capabilities are all in scope.
   */
  private evaluateServingAdvisories(): void {
    const context = this.getServingContext?.();
    if (!context) return;

    const advisories = this.advisoryReporter.next({
      modelId: context.modelId,
      modelProfile: context.modelProfile,
      configuredPromptTokens: context.configuredPromptTokens,
      discovered: context.discovered,
      completionMaxTokens: context.completionMaxTokens,
      modelIdentity: context.modelIdentity,
      providerSupport: context.providerSupport,
      cacheHitRatio: this.kvReuse.average,
      cacheSamples: this.kvReuse.samples
    });

    for (const advisory of advisories) {
      this.store.setHarnessInlineNotice(
        `${advisory.title} — ${advisory.detail}`,
        servingAdvisoryNoticePhrase(advisory)
      );
    }
  }
}

/** A breakdown read outside a turn (after `/compact`) has no budget of its own: it keeps the last turn's. */
function withKnownCompactionPoint(
  next: ContextBreakdown,
  previous: ContextBreakdown | undefined
): ContextBreakdown {
  return next.compactAtTokens > 0 || !previous
    ? next
    : { ...next, compactAtTokens: previous.compactAtTokens };
}
