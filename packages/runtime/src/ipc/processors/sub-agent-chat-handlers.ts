/** A sub-agent's own chat on demand: its rows and what it streams right now, which the state wire never carries. */
import {
  finishedSubAgentRows,
  runningSubAgentChat
} from "../../agent/event-bridge/sub-agent-chat.js";
import { stopRunningSubAgent } from "../../agent/sub-agent/sub-agent-user-stop.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { SessionData } from "../../sessions/session-data.js";
import { restoreSessionMessages } from "../../sessions/session-restore.js";
import { withFullStepDetail } from "../step-detail-fetch.js";
import { applyTranscriptViewport } from "../transcript-viewport.js";
import {
  findMessageReasoningInMessages,
  findTurnInMessages,
  type HeavyMessageDetails,
  type HeavyTurnDetails
} from "../turn-fidelity-details.js";
import { projectChatForWire, WIRE_VIEWPORT_BYTE_BUDGET } from "../turn-fidelity-plane.js";
import type { SessionProcessorContext } from "./session-processor-types.js";

interface SubAgentRows {
  messages: StoreMessage[];
  /** The chat's live state while a run of the agent goes on. */
  live: AgentState | undefined;
}

function storedRows(session: SessionData | null, id: string): StoreMessage[] {
  if (!session) throw new Error(`Session not found: ${id}`);
  return restoreSessionMessages(session.messages);
}

/** Every run of `agentId` in the chat `id` as one conversation, oldest first. */
function rowsOf({ deps }: SessionProcessorContext, id: string, agentId: string): SubAgentRows {
  const state = deps.store.getState();
  const shown = state.sessionId === id;
  if (!shown && !deps.loadSession) {
    throw new Error("Session loading is not available in this runtime");
  }
  const parent = shown ? state.messages : storedRows(deps.loadSession!(id), id);
  if (!parent.some((message) => message.subAgentRun?.agentId === agentId)) {
    throw new Error(`Sub-agent not found: ${agentId}`);
  }
  const live = shown ? runningSubAgentChat(deps.store, agentId)?.state() : undefined;
  const finished = finishedSubAgentRows(parent, agentId);
  return { messages: live ? [...finished, ...live.messages] : finished, live };
}

export function handleFetchSubAgentChat(context: SessionProcessorContext, params: unknown) {
  const { id, agentId } = (params ?? {}) as { id?: string; agentId?: string };
  if (!id || !agentId) throw new Error("fetchSubAgentChat requires id and agentId");
  const { messages, live } = rowsOf(context, id, agentId);
  const light = projectChatForWire(messages, live?.liveTurnPresentation);
  const window = applyTranscriptViewport(
    light.messages,
    light.messages.length,
    WIRE_VIEWPORT_BYTE_BUDGET
  );
  return {
    success: true,
    agentId,
    messages: window.messages,
    olderAvailable: window.olderAvailable,
    generating: live !== undefined,
    liveTurnPresentation: light.liveTurnPresentation,
    streamingText: live?.streamingText ?? null,
    streamingReasoning: live?.streamingReasoning ?? null
  };
}

/** Only an agent of the chat named is stopped. */
export function handleStopSubAgent({ deps }: SessionProcessorContext, params: unknown) {
  const { id, agentId } = (params ?? {}) as { id?: string; agentId?: string };
  if (!id || !agentId) throw new Error("stopSubAgent requires id and agentId");
  const own =
    deps.store.getState().sessionId === id &&
    runningSubAgentChat(deps.store, agentId) !== undefined;
  return { success: own && stopRunningSubAgent(agentId) };
}

/** A sub-agent turn's whole steps, for `fetchTurnDetails` with an `agentId`. */
export function subAgentTurnDetails(
  context: SessionProcessorContext,
  id: string,
  agentId: string,
  turnId: string
): HeavyTurnDetails | null {
  const { messages, live } = rowsOf(context, id, agentId);
  const found = findTurnInMessages(messages, turnId);
  const rail = live?.liveTurnPresentation;
  if (found || rail?.turnId !== turnId) return found;
  return { turnId, assistantMessageId: "", turnPresentation: rail };
}

/** A sub-agent row's whole bodies, for `fetchMessageDetails` with an `agentId`. */
export function subAgentMessageDetails(
  context: SessionProcessorContext,
  id: string,
  agentId: string,
  messageId: string
): HeavyMessageDetails | null {
  const { messages } = rowsOf(context, id, agentId);
  const found = findMessageReasoningInMessages(messages, messageId);
  return found && withFullStepDetail(found, messages);
}
