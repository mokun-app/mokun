/**
 * An FYI from another session, delivered to a chat that is not running
 * (`intent: "inform"`, `session-message-delivery.ts`): it joins the transcript
 * and the model's history as a user-role row without starting a run, so the
 * chat reads it when its next run begins. History only grows at its end — a
 * cold chat has no history yet and builds it from the stored row.
 */
import type { AgentStore } from "./agent-store.js";
import type { SessionMessageOrigin } from "./agent-store-types.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";
import { noteUntrustedProse } from "./provenance/semantic-provenance.js";

export function recordSessionNote(
  store: AgentStore,
  session: ControllerSessionState,
  text: string,
  origin: SessionMessageOrigin
): void {
  store.applySteeredUserMessage(text, undefined, origin);
  const orchestrators = new Set([session.sessionOrchestrator, session.currentOrchestrator]);
  for (const orchestrator of orchestrators) {
    orchestrator?.appendHistoryMessage({ role: "user", content: text });
  }
  const ledger = session.existingLedger(store.getState().sessionId);
  if (ledger) noteUntrustedProse(ledger, text);
}
