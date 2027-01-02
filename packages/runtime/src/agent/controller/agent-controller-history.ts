/**
 * Model-facing history on a conversation switch or cut: cold restore from a
 * stored session, and truncation after rewind / regenerate / edit.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import type { AgentStore } from "../store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import type { ControllerToolSurface } from "./agent-controller-tool-surface.js";
import { UsageLedger } from "../turn/provider-limits/usage-ledger.js";
import { resolveHistoryAfterConversationTruncate } from "../history-utils.js";

/**
 * Restore a previous session's conversation into the active orchestrator's
 * history. Called after loadSession (cold start) — the store projection is
 * intentional here because there is no live full-fidelity history to keep.
 * Same-session rewind/regenerate/edit must use {@link truncateConversationHistory}.
 */
export function restoreConversationHistory(
  session: ControllerSessionState,
  toolSurface: ControllerToolSurface,
  deps: Pick<AgentControllerDeps, "sessionsDir" | "skillService">,
  store: AgentStore,
  messages: ProviderMessage[]
): void {
  // If there's a live orchestrator, push the history into it directly.
  if (session.currentOrchestrator) {
    session.currentOrchestrator.setHistory(messages.map((message) => ({ ...message })));
  }
  // Also reset the session orchestrator so the next new-orchestrator creation
  // picks up the restored messages via toProviderHistoryMessages.
  session.sessionOrchestrator = null;
  session.sessionModeKey = null;
  session.resetContextEpoch();
  // The memoized system prompt carries the previous conversation's ambient
  // baseline (workspace summary, artifact folders) — never serve it to the
  // restored one.
  session.promptCache = null;
  // Task-enabled / held MCP must not leak across conversations.
  toolSurface.resetForSession();
  deps.skillService?.clearSessionSkills?.();
  const ledger = new UsageLedger(
    deps.sessionsDir === undefined ? {} : { persistDir: deps.sessionsDir }
  );
  const usageLedger = ledger.bindSession(store.getState().sessionId);
  const contextTokens = contextOfLastRequest(ledger, store.getState().messages);
  store.setState((prev) => ({
    ...prev,
    activeSkills: undefined,
    toolCallLifecycleLog: [],
    toolCallRecords: [],
    composerQueue: [],
    contextTokens,
    usageLedger
  }));
}

/** How full the context was at the chat's last request; 0 (not known) once it was compacted after that. */
function contextOfLastRequest(ledger: UsageLedger, messages: readonly StoreMessage[]): number {
  const last = ledger.lastRequest();
  if (!last) return 0;
  const compacted = messages.some(
    (message) => message.compaction?.status === "completed" && message.createdAt > last.at
  );
  return compacted ? 0 : last.promptTokens;
}

/**
 * Truncate model-facing history to match retained store messages after
 * rewind / regenerate / edit. Prefer slicing the live orchestrator
 * history so tool results stay full-fidelity; only fall back to the store
 * projection when no live history exists or its context bridge no longer
 * matches the retained transcript. `previousMessages` is the transcript
 * before the cut — without it a live bridge cannot be trusted. Returns the way
 * back: it puts the live history as it was; without one the next send reads the
 * store.
 */
export function truncateConversationHistory(
  session: ControllerSessionState,
  store: AgentStore,
  retainedMessages: StoreMessage[],
  previousMessages?: readonly StoreMessage[]
): () => void {
  const state = store.getState();
  const live =
    session.sessionOrchestrator?.getHistory() ?? session.currentOrchestrator?.getHistory() ?? null;
  const messages = resolveHistoryAfterConversationTruncate({
    liveHistory: live,
    retainedStoreMessages: retainedMessages,
    ...(previousMessages ? { previousStoreMessages: previousMessages } : {}),
    coldStartState: { ...state, messages: retainedMessages }
  });
  const copy = messages.map((message) => ({ ...message }));
  if (session.currentOrchestrator) {
    session.currentOrchestrator.setHistory(copy.map((message) => ({ ...message })));
  }
  if (session.sessionOrchestrator) {
    session.sessionOrchestrator.setHistory(copy.map((message) => ({ ...message })));
  } else if (session.currentOrchestrator) {
    // Keep the truncated live history available for seedHistoryForNewOrchestrator
    // — nulling the session orchestrator here would force a stub rebuild on send.
    session.sessionOrchestrator = session.currentOrchestrator;
  }
  // Notices after the truncate point must not be assumed admitted.
  session.resetContextEpoch();
  const before = live?.map((message) => ({ ...message }));
  return () => {
    if (before) {
      for (const orchestrator of new Set([
        session.sessionOrchestrator,
        session.currentOrchestrator
      ]))
        orchestrator?.setHistory(before.map((message) => ({ ...message })));
    }
    session.resetContextEpoch();
  };
}

/**
 * Makes the model's history say what the user heard of its latest answer
 * (`kept`, `original` being what the model wrote). Only unserved bytes move:
 * the answer is rewritten in place while it is the history's last message; a
 * run cut before the answer was committed gets `kept` appended after the
 * user's turn or the tool results. An answer already served in a later request
 * stays as written (`HistoryPrefixGuard` pins any rewrite of it back), so the
 * model keeps its own full text there. Returns whether history changed.
 */
export function cutAssistantTextInHistory(
  session: ControllerSessionState,
  original: string,
  kept: string
): boolean {
  let changed = false;
  const orchestrators = new Set([session.sessionOrchestrator, session.currentOrchestrator]);
  for (const orchestrator of orchestrators) {
    const history = orchestrator?.getHistory();
    if (!orchestrator || !history) continue;
    const next = history.map((message) => ({ ...message }));
    if (!cutTail(next, original, kept)) continue;
    orchestrator.setHistory(next);
    changed = true;
  }
  return changed;
}

/** The two unserved edits, in place on a copy of the history. */
function cutTail(history: ProviderMessage[], original: string, kept: string): boolean {
  const last = history.at(-1);
  if (!last) return false;
  const answered = (message: ProviderMessage): boolean =>
    message.role === "assistant" &&
    typeof message.content === "string" &&
    messageContentText(message.content).trim() === original.trim();
  if (answered(last)) {
    last.content = kept;
    return true;
  }
  const open = last.role === "user" || last.role === "tool";
  if (!open || kept.trim() === "" || history.some(answered)) return false;
  history.push({ role: "assistant", content: kept });
  return true;
}
