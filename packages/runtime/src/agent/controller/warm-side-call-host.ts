/**
 * When a warm side call may start on a conversation: the controller-side half
 * of `warm-side-call.ts`. A side call appended to the live prefix needs the
 * server's slot, so it never starts while this chat runs a turn or while
 * another chat has a submit open on the same self-hosted server (one slot: the
 * call would queue behind the turn and evict its KV state); the caller then
 * takes the path it has without a side call. A hosted API has no such slot.
 */

import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import type { AgentStore } from "../store/agent-store.js";
import { isSelfHostedProviderUrl } from "../../models/provider-url-utils.js";
import { kvSlotLeaseFor } from "../kv-slot-session-guard.js";
import {
  runWarmSideCall,
  type WarmSideCallFailure,
  type WarmSideCallOutcome
} from "../warm-side-call-run.js";

/** Failures of the reply itself: the same brief without the conversation can still be answered. */
const DRAWN_OFF: ReadonlySet<WarmSideCallFailure> = new Set(["empty", "truncated", "tool_call"]);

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
  if (!baseUrl || !isSelfHostedProviderUrl(baseUrl)) return null;
  return kvSlotLeaseFor(baseUrl).busyOtherThan(state.sessionId) ? "endpoint_busy" : null;
}

export interface WarmSideCallLane {
  /**
   * One side call on the live prefix; a refusal when a turn holds the slot. `coldToo`: the brief
   * stands on its own, so a chat without a live prefix, or one that drew the model off it, sends it alone to its model.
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
      const alone = { ...call, surface: undefined, ...(coldModelId ? { coldModelId } : {}) };
      const answer = await runWarmSideCall(deps.gateway, { ...alone, surface }, signal);
      if (answer.ok || !surface || !coldModelId || signal?.aborted) return answer;
      // The conversation drew the model off the brief (a tool call, thoughts up to the limit).
      return DRAWN_OFF.has(answer.reason) ? runWarmSideCall(deps.gateway, alone, signal) : answer;
    },
    noteHistoryFact: (content) =>
      session.activeOrchestrator()?.history.addSystemNoticeOnce(content, { latestOnly: true }) ===
      true
  };
}
