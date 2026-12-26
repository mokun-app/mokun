/**
 * User-initiated session compaction (`/compact`).
 *
 * Automatic pressure compaction must respect the model-bridge epoch. An
 * explicit user control is the intentional exception: it may splice a new
 * bridge mid-epoch and pay one re-prefill to free context now.
 */

import type { OwnerCallbacksHost } from "./host-owner-callbacks.js";
import type { ModelRole } from "../../models/types.js";
import { getTokenEstimateCalibration } from "../../models/token-calibration.js";
import { buildContextBreakdown } from "../context-breakdown.js";
import { estimatePromptTokens } from "../turn/provider-limits/provider-payload-policy.js";
import { PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS } from "../turn/history/prompt-compaction-policy.js";
import {
  buildCompactionBridgeTurn,
  type CompactionBridgeTurnHost
} from "./compaction-bridge-turn.js";
import type { HistoryManager } from "./history/history-manager.js";
import type {
  CompactionBridgeTurn,
  HistoryCompactionResult
} from "../turn/history/history-manager-types.js";
import type { OrchestratorHost } from "./phases/types.js";
import type { RunHandleState } from "./host-run-state.js";
import type { ToolSurfaceState } from "./host-tool-surface-state.js";

export interface UserCompactionHost
  extends
    Pick<
      OrchestratorHost,
      | "systemPrompt"
      | "id"
      | "eventEmitter"
      | "activeRunControls"
      | "modelProfileCache"
      | "modelForRole"
    >,
    OwnerCallbacksHost<"getServedContextTokens"> {
  readonly toolSurface: Pick<ToolSurfaceState, "lastLiveTurnSurface">;
  readonly run: Pick<RunHandleState, "abortController" | "holdAbort" | "releaseAbort">;
  history: HistoryManager;
  afterStructuralCompaction(bridgeSummary?: string): Promise<void>;
}

export interface UserCompactionOutcome extends HistoryCompactionResult {
  /** Messages in the live history before the attempt. */
  messageCountBefore: number;
  /** Messages after the attempt (unchanged when compacted is false). */
  messageCountAfter: number;
}

/**
 * The warm append-turn shape of the conversation's last live request, built by
 * the same function as the automatic path's.
 * Undefined (deterministic seed) before any live turn ran, or when the model
 * now serving the role is not the one whose KV state is warm.
 */
export async function resolveUserCompactionBridgeTurn(
  host: Pick<UserCompactionHost, "toolSurface" | "modelProfileCache" | "modelForRole"> &
    CompactionBridgeTurnHost,
  role: ModelRole,
  abortSignal?: AbortSignal
): Promise<CompactionBridgeTurn | undefined> {
  const surface = host.toolSurface.lastLiveTurnSurface;
  if (!surface) return undefined;
  const { modelId } = await host.modelForRole(role);
  if (surface.modelId !== modelId) return undefined;
  return buildCompactionBridgeTurn(host, {
    role,
    modelId,
    modelProfile: host.modelProfileCache.get(modelId),
    tools: surface.tools,
    enableThinking: surface.enableThinking,
    reasoningEffort: surface.reasoningEffort,
    renderLivePrefix: surface.renderLivePrefix,
    abortSignal
  });
}

/**
 * The context as it stands after a manual compaction, so the composer's meter
 * shows the smaller prompt now instead of after the next turn. Counted on the
 * stored history (system prompt first), never by rendering a request: a render
 * would mark history as served and move the KV-safe optimization checkpoints.
 * Its compaction point is unknown outside a turn; the store keeps the last one.
 */
function publishCompactedContext(host: UserCompactionHost): void {
  const surface = host.toolSurface.lastLiveTurnSurface;
  const messages = [
    { role: "system" as const, content: host.systemPrompt },
    ...host.history.getHistory()
  ];
  const counted = estimatePromptTokens(messages, surface?.tools);
  host.eventEmitter.emit({
    type: "stream_telemetry",
    orchestratorId: host.id,
    promptTokens: Math.round(counted * getTokenEstimateCalibration(surface?.modelId ?? "")),
    contextBreakdown: buildContextBreakdown({
      messages,
      toolSpecs: surface?.tools,
      compactAtTokens: 0,
      noticeOrigin: (content) => host.history.noticeOriginOf(content)
    })
  });
}

/**
 * Force a structural context bridge, bypassing the automatic epoch no-op. The
 * bridge call holds the session's run-abort slot, so `cancel()` stops it.
 */
export async function runUserInitiatedCompaction(
  host: UserCompactionHost,
  role: ModelRole = "main"
): Promise<UserCompactionOutcome> {
  const messageCountBefore = host.history.getHistoryLength();
  const ownController = host.run.abortController ? undefined : new AbortController();
  if (ownController) host.run.holdAbort(ownController);
  try {
    const bridgeTurn = await resolveUserCompactionBridgeTurn(
      host,
      role,
      host.run.abortController?.signal
    );
    const result = await host.history.maybeCompactHistory(role, 1, {
      trigger: "manual",
      force: true,
      tokenPressure: true,
      bypassEpochGate: true,
      keepRecentTurns: PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS,
      fallbackRecentMessages: 10,
      ...(bridgeTurn ? { bridgeTurn } : {})
    });
    if (result.compacted) {
      await host.afterStructuralCompaction(result.summary);
      publishCompactedContext(host);
    }
    return {
      ...result,
      messageCountBefore,
      messageCountAfter: host.history.getHistoryLength()
    };
  } finally {
    if (ownController && host.run.abortController === ownController) host.run.releaseAbort();
  }
}
