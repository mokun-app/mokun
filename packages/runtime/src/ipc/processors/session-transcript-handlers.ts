import { migrateTurnPresentations } from "../../agent/presentation/turn-presentation-migrate.js";
import { restoreSessionMessages, restoreTodosFromSession } from "../../sessions/session-restore.js";
import {
  exportSessionJson,
  exportSessionTranscript,
  normalizeExportFormat
} from "../../sessions/session-export.js";
import { toProviderHistoryMessages } from "../../agent/history-utils.js";
import { projectMessagesForWire, WIRE_VIEWPORT_BYTE_BUDGET } from "../turn-fidelity-plane.js";
import {
  findTurnInMessages,
  findTurnInSession,
  findMessageReasoningInMessages,
  findMessageReasoningInSession
} from "../turn-fidelity-details.js";
import {
  applyTranscriptViewport,
  selectOlderMessagePage,
  WIRE_MESSAGE_VIEWPORT,
  WIRE_OLDER_MESSAGES_PAGE
} from "../transcript-viewport.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  messageActionsById,
  runtimeSurface,
  withMessageActions,
  type MessageActionScope
} from "../../agent/presentation/message-actions.js";
import { authoredAnswerText } from "../../utils/authored-answer-text.js";
import { withFullStepDetail, withWholeStepOutputs } from "../step-detail-fetch.js";
import type { SessionProcessorContext } from "./session-processor-types.js";
import { subAgentMessageDetails, subAgentTurnDetails } from "./sub-agent-chat-handlers.js";

/** A record read without a migrating loader, restored the way those loaders return it. */
function restoreMigrated(messages: Parameters<typeof restoreSessionMessages>[0]) {
  return migrateTurnPresentations(restoreSessionMessages(messages)).messages;
}

/** An answer with the text it was authored with; other rows as they are. */
function asAuthored(message: StoreMessage): StoreMessage {
  const text = authoredAnswerText(message);
  if (text === message.text) return message;
  const { modelText: _moved, ...rest } = message;
  return { ...rest, text };
}

export function handlePeekSession(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { id, authored } = params as { id: string; authored?: boolean };
  const project = (rows: StoreMessage[]) =>
    projectMessagesForWire(authored ? rows.map(asAuthored) : rows, Boolean(deps.turnFidelity));
  // A live chat (focused or running in the background) is read from its
  // store: its file lags the run (autosave is debounced, the final text
  // streams in place).
  const liveStore =
    id === deps.store.getState().sessionId ? deps.store : deps.sessionDeps?.(id)?.store;
  if (liveStore) {
    const live = liveStore.getState().messages;
    const { messages, olderAvailable } = applyTranscriptViewport(
      project(live),
      WIRE_MESSAGE_VIEWPORT,
      WIRE_VIEWPORT_BYTE_BUDGET
    );
    return { success: true, messages, olderAvailable };
  }
  if (deps.loadRestoredSessionMessagePage) {
    const selected = deps.loadRestoredSessionMessagePage(
      id,
      Number.POSITIVE_INFINITY,
      WIRE_MESSAGE_VIEWPORT
    );
    if (!selected) throw new Error(`Session not found: ${id}`);
    const light = project(selected.messages);
    return {
      success: true,
      messages: light,
      olderAvailable: selected.olderAvailable
    };
  }
  const read = deps.readSession ?? deps.loadSession;
  if (!read) {
    throw new Error("Session loading is not available in this runtime");
  }
  const session = read(id);
  if (!session) throw new Error(`Session not found: ${id}`);
  const restored = restoreMigrated(session.messages);
  // Turn-Fidelity Plane + viewport: peek matches the open snapshot budget.
  const light = project(restored);
  const { messages, olderAvailable } = applyTranscriptViewport(
    light,
    WIRE_MESSAGE_VIEWPORT,
    WIRE_VIEWPORT_BYTE_BUDGET
  );
  return { success: true, messages, olderAvailable };
}

export function handleFetchTurnDetails(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { id, turnId, agentId } = (params ?? {}) as {
    id?: string;
    turnId?: string;
    agentId?: string;
  };
  if (!id || !turnId) throw new Error("fetchTurnDetails requires id and turnId");
  if (agentId) {
    const turn = subAgentTurnDetails(context, id, agentId, turnId);
    if (!turn) throw new Error(`Turn not found: ${turnId}`);
    return { success: true, turn };
  }
  // Fast path: the loaded session's store holds the full, un-projected turn.
  const state = deps.store.getState();
  if (state.sessionId === id) {
    const found = findTurnInMessages(state.messages, turnId);
    if (found) return { success: true, turn: found };
    // The live rail is projected on the open snapshot. Full episode text
    // stays on the store object until the turn commits onto a message.
    const live = state.liveTurnPresentation;
    if (live && live.turnId === turnId && live.steps.length > 0) {
      const { bodiesDeferred: _deferred, ...full } = live;
      return {
        success: true,
        turn: {
          turnId,
          assistantMessageId: "",
          turnPresentation: full
        }
      };
    }
  }
  // Disk path: another session, or the store does not hold this turn.
  if (!deps.loadSession) {
    throw new Error("Session loading is not available in this runtime");
  }
  const session = deps.loadSession(id);
  if (!session) throw new Error(`Session not found: ${id}`);
  const found = findTurnInSession(session, turnId);
  if (!found) throw new Error(`Turn not found: ${turnId}`);
  return { success: true, turn: found };
}

export function handleFetchMessageDetails(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  const { id, messageId, agentId } = (params ?? {}) as {
    id?: string;
    messageId?: string;
    agentId?: string;
  };
  if (!id || !messageId) throw new Error("fetchMessageDetails requires id and messageId");
  if (agentId) {
    const message = subAgentMessageDetails(context, id, agentId, messageId);
    if (!message) throw new Error(`Message not found: ${messageId}`);
    return { success: true, message };
  }
  const state = deps.store.getState();
  if (state.sessionId === id) {
    const found = findMessageReasoningInMessages(state.messages, messageId);
    if (found) return { success: true, message: withFullStepDetail(found, state.messages) };
  }
  if (!deps.loadSession) {
    throw new Error("Session loading is not available in this runtime");
  }
  const session = deps.loadSession(id);
  if (!session) throw new Error(`Session not found: ${id}`);
  const found = findMessageReasoningInSession(session, messageId);
  if (!found) throw new Error(`Message not found: ${messageId}`);
  return { success: true, message: withFullStepDetail(found, session.messages) };
}

export function handleFetchOlderMessages(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  const { id, beforeOrder, limit } = (params ?? {}) as {
    id?: string;
    beforeOrder?: number;
    limit?: number;
  };
  if (!id || typeof beforeOrder !== "number") {
    throw new Error("fetchOlderMessages requires id and beforeOrder");
  }
  const pageLimit =
    typeof limit === "number" && limit > 0
      ? Math.min(limit, WIRE_OLDER_MESSAGES_PAGE * 2)
      : WIRE_OLDER_MESSAGES_PAGE;

  const state = deps.store.getState();
  const scope = {
    surface: runtimeSurface(deps),
    incognito: state.sessionId === id && state.incognito === true
  } as const;
  const activeMessages = state.sessionId === id ? state.messages : null;
  if (!activeMessages && deps.loadRestoredSessionMessagePage) {
    const selected = deps.loadRestoredSessionMessagePage(id, beforeOrder, pageLimit);
    if (!selected) throw new Error(`Session not found: ${id}`);
    return olderPageResult(deps.turnFidelity, selected, scope);
  }
  let messages = activeMessages;
  if (!messages) {
    if (deps.loadRestoredSessionMessages) {
      messages = deps.loadRestoredSessionMessages(id);
      if (!messages) throw new Error(`Session not found: ${id}`);
    } else if (!deps.loadSession) {
      throw new Error("Session loading is not available in this runtime");
    } else {
      const session = deps.loadSession(id);
      if (!session) throw new Error(`Session not found: ${id}`);
      messages = restoreMigrated(session.messages);
    }
  }
  return olderPageResult(
    deps.turnFidelity,
    selectOlderMessagePage(messages, beforeOrder, pageLimit),
    scope
  );
}

/**
 * An older page on the wire: light rows, and within the same byte budget as the
 * open window. Rows the budget drops are the page's oldest — the client's next
 * `beforeOrder` is the oldest row it received, so they come with the next page.
 */
function olderPageResult(
  turnFidelity: SessionProcessorContext["deps"]["turnFidelity"],
  selected: { messages: StoreMessage[]; olderAvailable: boolean },
  scope: Pick<MessageActionScope, "surface" | "incognito">
): { success: true; messages: StoreMessage[]; olderAvailable: boolean } {
  const light = projectMessagesForWire(selected.messages, Boolean(turnFidelity));
  const bounded = applyTranscriptViewport(light, light.length, WIRE_VIEWPORT_BYTE_BUDGET);
  // A page always has newer rows after it; rows before it exist while history remains.
  const actions = messageActionsById(selected.messages, {
    ...scope,
    earlierRows: selected.olderAvailable,
    laterRows: true
  });
  return {
    success: true,
    messages: withMessageActions(bounded.messages, actions),
    olderAvailable: selected.olderAvailable || bounded.olderAvailable
  };
}

export function handleLoadSession(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { id } = params as { id: string };
  if (deps.switchSession) {
    deps.switchSession(id);
    return { success: true };
  }
  if (!deps.loadSession) {
    throw new Error("Session loading is not available in this runtime");
  }
  const session = deps.loadSession(id);
  if (!session) throw new Error(`Session not found: ${id}`);
  const restored = restoreMigrated(session.messages);
  deps.store.beginSession({
    sessionId: id,
    // Headless fallback: no settings to resolve the chat's pick against.
    modelPick: null,
    messages: restored,
    todos: restoreTodosFromSession(session, restored),
    activeTodoObligationEpochId:
      typeof (session as { activeTodoObligationEpochId?: unknown }).activeTodoObligationEpochId ===
      "string"
        ? (session as { activeTodoObligationEpochId: string }).activeTodoObligationEpochId
        : null
  });
  const restoredNotice = { session: id.slice(0, 18), messages: restored.length };
  deps.store.applyNotice("session_restored", restoredNotice, "control");
  deps.agentController.restoreHistory(
    toProviderHistoryMessages(
      { ...deps.store.getState(), messages: restored },
      Number.MAX_SAFE_INTEGER
    )
  );
  if (session.contextEpoch) {
    deps.agentController.hydrateContextEpoch(session.contextEpoch);
  }
  return { success: true };
}

export function handleExportSession(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { id, format } = (params ?? {}) as { id?: string; format?: string };
  const sessionId =
    typeof id === "string" && id.trim() ? id.trim() : deps.store.getState().sessionId;
  const live = deps.store.getState();
  const stored = deps.readSession?.(sessionId) ?? null;
  const record =
    sessionId === live.sessionId ? null : (stored ?? deps.loadSession?.(sessionId) ?? null);
  const messages = sessionId === live.sessionId ? live.messages : (record?.messages ?? []);
  // The open chat's messages are live; its name is only on its record.
  const title = stored?.title ?? record?.title;
  if (format === "json") {
    // Full fidelity for analysis: stored-form messages plus the record's
    // columns — the archive envelope, regenerated from the database.
    const exported = exportSessionJson({
      id: sessionId,
      ...(title ? { title } : {}),
      messages: messages.map((message) => ({ ...message })),
      record: record ? { ...record } : null
    });
    return { success: true, ...exported };
  }
  // A stored record is read raw: restore gives its rows what the app would show.
  const shown = sessionId === live.sessionId ? live.messages : restoreMigrated(messages);
  const exported = exportSessionTranscript(
    {
      ...(title ? { title } : {}),
      messages: withWholeStepOutputs(shown)
    },
    normalizeExportFormat(format)
  );
  return { success: true, ...exported };
}
