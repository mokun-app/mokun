/**
 * Orchestrator event routing for `AgentEventBridge`: one handler per event
 * type, the run-level ones (stop, turn start, phase, status) living here and
 * the larger ones in their own `event-bridge-*` modules.
 */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type {
  AnyAgentEvent,
  CompactionActivityAgentEvent,
  ContextCompactedAgentEvent,
  StatusAgentEvent,
  TurnPhaseAgentEvent
} from "./events.js";
import {
  handleChildAddedEvent,
  handleChildFinishedEvent,
  handleChildProgressEvent
} from "./event-bridge-child-added.js";
import { handleContentEvent, preserveVisibleStreamingTurn } from "./event-bridge-streaming.js";
import { handleToolCallEvent, handleToolProgressEvent } from "./event-bridge-tool-call.js";
import { handleToolResultEvent } from "./event-bridge-tool-result.js";
import { handleTurnDiscardedEvent, handleTurnEndedEvent } from "./event-bridge-turn-lifecycle.js";
import {
  formatProviderError,
  normalizeProviderError,
  providerErrorNoticePhrase
} from "../provider/provider-errors.js";

/** The activity pulse opens the checkpoint row; a pulse that ends without a commit fails it. */
function handleCompactionActivity(
  bridge: AgentEventBridge,
  event: CompactionActivityAgentEvent
): void {
  const active = event.active === true;
  bridge.store.setCompactingActivity(active);
  bridge.store.applyCompaction(
    active ? { kind: "begin", trigger: event.trigger ?? "auto" } : { kind: "settle" }
  );
}

function handleContextCompacted(bridge: AgentEventBridge, event: ContextCompactedAgentEvent): void {
  bridge.store.applyCompaction({
    kind: "commit",
    trigger: event.trigger,
    summary: event.summary,
    bridgeSource: event.bridgeSource,
    replacedMessages: event.replacedMessages,
    retained: event.retained
  });
}

function handleStopRequested(bridge: AgentEventBridge): void {
  bridge.cancelInFlightTools("Stopped by user");
  preserveVisibleStreamingTurn(bridge);
  bridge.finalizeUserTurnPresentation("cancelled");
  bridge.store.setLoading(false);
  bridge.store.setGenerationOutcome("stopped");
}

function handleTurnStarted(bridge: AgentEventBridge): void {
  preserveVisibleStreamingTurn(bridge);
  bridge.liveTurnTracker.beginModelTurn();
  bridge.streamedToolCallPreviews.clear();
  bridge.streamedToolCallSignatures.clear();
  bridge.designDraft?.clear();
  bridge.openTurnAssistantId = null;
  bridge.lastTurnEndedCommittedAssistant = false;
  // Reset telemetry values at the start of each turn
  bridge.telemetry.resetForTurn();
  bridge.store.setTelemetry(-1, undefined);
  bridge.store.resetCompletionTokens();
  bridge.store.setStreamingText("");
  bridge.store.setStreamingReasoning("");
  // Re-assert generating=true — this fires at the start of every LLM
  // call, including those after tool execution, so the status indicator
  // stays active throughout the whole agent loop.
  bridge.store.setState((prev) => ({
    ...prev,
    generating: true,
    generationPhase: "working",
    generationNotice: undefined
  }));
}

function handleTurnPhase(bridge: AgentEventBridge, phaseEvent: TurnPhaseAgentEvent): void {
  if (phaseEvent.phase === "awaiting_permission") {
    bridge.store.setSuspendedGenerationPhase("awaiting_permission");
  } else if (phaseEvent.phase === "awaiting_input") {
    bridge.store.setSuspendedGenerationPhase("awaiting_input");
  } else {
    const current = bridge.store.getState().generationPhase;
    if (current === "awaiting_permission" || current === "awaiting_input") {
      bridge.store.setSuspendedGenerationPhase("working");
    }
  }
}

function handleStatusEvent(bridge: AgentEventBridge, statusEvent: StatusAgentEvent): void {
  if (statusEvent.status === "thinking") {
    bridge.store.setLoading(true);
  } else if (statusEvent.status === "idle" || statusEvent.status === "closed") {
    bridge.store.setLoading(false);
  } else if (statusEvent.status === "error" && statusEvent.error) {
    const notice = formatProviderError(statusEvent.error);
    // Provider dropped the SSE mid-tool-args: fail in-flight rows with
    // that reason before freezing the turn (finalize alone would mark
    // them "completed" and hide the disconnect).
    bridge.failInFlightToolsForProviderError(statusEvent.error);
    bridge.finalizeUserTurnPresentation();
    bridge.store.setGenerationOutcome(
      "failed",
      notice,
      normalizeProviderError(statusEvent.error).kind,
      providerErrorNoticePhrase(statusEvent.error)
    );
  }
}

export function handleBridgeEvent(bridge: AgentEventBridge, event: AnyAgentEvent): void {
  switch (event.type) {
    case "stream_telemetry":
      bridge.telemetry.apply(event);
      break;
    case "stop_requested":
      handleStopRequested(bridge);
      break;
    case "turn_started":
      handleTurnStarted(bridge);
      break;
    case "turn_phase":
      handleTurnPhase(bridge, event);
      break;
    case "content":
      handleContentEvent(bridge, event);
      break;
    case "turn_ended":
      handleTurnEndedEvent(bridge, event);
      break;
    case "turn_discarded":
      handleTurnDiscardedEvent(bridge, event);
      break;
    case "status":
      handleStatusEvent(bridge, event);
      break;
    case "compaction_activity":
      handleCompactionActivity(bridge, event);
      break;
    case "context_compacted":
      handleContextCompacted(bridge, event);
      break;
    case "child_added":
      handleChildAddedEvent(bridge, event);
      break;
    case "child_progress":
      handleChildProgressEvent(bridge, event);
      break;
    case "child_finished":
      handleChildFinishedEvent(bridge, event);
      break;
    case "tool_call":
      handleToolCallEvent(bridge, event);
      break;
    case "tool_progress":
      handleToolProgressEvent(bridge, event);
      break;
    case "tool_result":
      handleToolResultEvent(bridge, event);
      break;
  }
}
