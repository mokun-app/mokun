/**
 * When a warm side call may start on a conversation: the controller-side half
 * of `warm-side-call.ts`. A side call appended to the live prefix needs the
 * server's slot, so it never starts while this chat runs a turn or while
 * another chat has a submit open on the same endpoint (one local slot: the
 * call would queue behind the turn and evict its KV state); the caller then
 * takes the path it has without a side call.
 */

import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import type { AgentStore } from "../store/agent-store.js";
import { kvSlotLeaseFor } from "../kv-slot-session-guard.js";
import { runWarmSideCall, type WarmSideCallOutcome } from "../warm-side-call-run.js";

export type WarmSideCallRefusal = "turn_running" | "endpoint_busy";

export type ControllerWarmSideCallOutcome =
  WarmSideCallOutcome | { ok: false; reason: WarmSideCallRefusal };

export function warmSideCallRefusal(
  deps: Pick<AgentControllerDeps, "getProviderBaseUrl">,
  store: AgentStore
): WarmSideCallRefusal | null {
  const state = store.getState();
  if (state.generating) return "turn_running";
  const baseUrl = deps.getProviderBaseUrl?.()?.trim();
  return baseUrl && kvSlotLeaseFor(baseUrl).busyOtherThan(state.sessionId) ? "endpoint_busy" : null;
}

export interface WarmSideCallLane {
  /**
   * One side call on the live prefix; a refusal when a turn holds the slot. `coldToo`: the brief
   * stands on its own, so a chat without a live prefix sends it alone to its model.
   */
  run(
    input: { brief: string; replyTokens: number; coldToo?: boolean },
    signal?: AbortSignal
  ): Promise<ControllerWarmSideCallOutcome>;
  /** Append one durable fact to the conversation's history; false when it is already the newest notice. */
  noteHistoryFact(content: string): boolean;
}

export function warmSideCallLane(
  deps: Pick<AgentControllerDeps, "getProviderBaseUrl" | "gateway">,
  store: AgentStore,
  session: Pick<ControllerSessionState, "activeOrchestrator" | "currentOrchestrator">
): WarmSideCallLane {
  return {
    async run(input, signal) {
      const refusal = warmSideCallRefusal(deps, store);
      if (refusal) return { ok: false, reason: refusal };
      const surface = session.currentOrchestrator?.getWarmTurnSurface();
      const { coldToo, ...call } = input;
      const coldModelId = coldToo ? store.getState().activeModel : undefined;
      return runWarmSideCall(
        deps.gateway,
        { ...call, surface, ...(coldModelId ? { coldModelId } : {}) },
        signal
      );
    },
    noteHistoryFact: (content) =>
      session.activeOrchestrator()?.history.addSystemNoticeOnce(content, { latestOnly: true }) ===
      true
  };
}
