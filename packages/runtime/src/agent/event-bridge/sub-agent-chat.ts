/**
 * A running sub-agent's own chat: a store and a bridge of its own, fed from its
 * progress events. Its thoughts, texts and tool rows are therefore the main
 * chat's in every respect, and a client draws them with the same code. The
 * parent's transcript keeps the finished run's rows beside its record
 * (`StoreMessage.subAgentTranscript`); neither is on the state wire
 * (`fetchSubAgentChat` reads them).
 */
import type { SubAgentProgress } from "../../contracts/sub-agent-progress.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { AnyAgentEvent } from "../events.js";
import { readableReport, withoutStreamingCapsule } from "../orchestrator/sub-agent-results.js";
import { AgentStore } from "../store/agent-store.js";
import { maxMessageOrder } from "../store/agent-store-session-reducers.js";
import type { AgentEventBridge } from "./agent-event-bridge.js";

/** A child event before it names its chat. */
type OwnEvent<T = AnyAgentEvent> = T extends AnyAgentEvent ? Omit<T, "orchestratorId"> : never;

/** One progress event as the event the main loop emits for the same thing; null where the chat shows nothing. */
function chatEvent(progress: SubAgentProgress): OwnEvent | null {
  switch (progress.kind) {
    case "turn_started":
      return { type: "turn_started" };
    case "text_streaming":
      return {
        type: "content",
        content: withoutStreamingCapsule(progress.content),
        reasoningContent: progress.reasoning
      };
    case "turn":
      return {
        type: "turn_ended",
        content: progress.toolCalls.length
          ? progress.content
          : readableReport(progress.content, "completed"),
        reasoningContent: progress.reasoning,
        toolCalls: progress.toolCalls
      };
    case "tool_started":
      return {
        type: "tool_call",
        toolName: progress.toolName,
        toolCallId: progress.toolCallId,
        arguments: progress.argumentsJson
      };
    case "tool_finished":
      return {
        type: "tool_result",
        toolName: progress.toolName,
        toolCallId: progress.toolCallId,
        arguments: progress.argumentsJson,
        ...(progress.previewed ? { simulated: true as const } : {}),
        ...(progress.result ?? { output: "" })
      };
    case "tool_activity":
    case "tool_streaming":
    case "parent_message":
      return null;
  }
}

/** The rows of `agentId`'s finished runs, oldest first. */
export function finishedSubAgentRows(
  messages: readonly StoreMessage[],
  agentId: string
): StoreMessage[] {
  return messages.flatMap((message) =>
    message.subAgentRun?.agentId === agentId ? (message.subAgentTranscript ?? []) : []
  );
}

export class SubAgentChat {
  private readonly store = new AgentStore();
  private readonly bridge: AgentEventBridge;

  constructor(
    parent: AgentEventBridge,
    private readonly agentId: string,
    brief: string
  ) {
    this.bridge = parent.forSubAgent(this.store);
    // A resumed agent's chat goes on below its earlier runs.
    const earlier = finishedSubAgentRows(parent.store.getState().messages, agentId);
    this.store.resetMessageCounter(maxMessageOrder(earlier));
    this.store.applyUserMessage(brief);
  }

  state(): AgentState {
    return this.store.getState();
  }

  apply(progress: SubAgentProgress): void {
    if (progress.kind === "parent_message") {
      this.store.applySteeredUserMessage(progress.text, this.bridge.splitLiveTurnBeforeSteer());
      return;
    }
    if (progress.kind === "tool_activity") {
      const { toolCallId, kind: _kind, ...update } = progress;
      if (this.bridge.liveTurnTracker.progressTool(toolCallId, update)) {
        this.bridge.syncLiveTurnPresentation();
      }
      return;
    }
    const event = chatEvent(progress);
    if (event) this.bridge.handle({ ...event, orchestratorId: this.agentId });
  }

  /** The run ended: what still streams or runs settles, and the rows are the parent's to keep. */
  finish(completed: boolean): StoreMessage[] {
    if (completed) this.bridge.finalizeUserTurnPresentation();
    else {
      this.bridge.cancelInFlightTools();
      this.bridge.settleStoppedTurn();
    }
    this.bridge.detach();
    return this.store.getState().messages;
  }
}

/** The chats of the runs in progress, by the conversation that started them. */
const running = new WeakMap<AgentStore, Map<string, SubAgentChat>>();

export function openSubAgentChat(parent: AgentEventBridge, agentId: string, brief: string): void {
  const chats = running.get(parent.store) ?? new Map<string, SubAgentChat>();
  running.set(parent.store, chats.set(agentId, new SubAgentChat(parent, agentId, brief)));
}

export function runningSubAgentChat(store: AgentStore, agentId: string): SubAgentChat | undefined {
  return running.get(store)?.get(agentId);
}

/** Ends the run's chat and returns its rows. */
export function closeSubAgentChat(
  store: AgentStore,
  agentId: string,
  completed: boolean
): StoreMessage[] | undefined {
  const chat = runningSubAgentChat(store, agentId);
  running.get(store)?.delete(agentId);
  return chat?.finish(completed);
}
