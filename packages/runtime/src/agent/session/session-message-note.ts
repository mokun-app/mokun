/**
 * An FYI from another session, delivered to a chat that is not running
 * (`intent: "inform"`, `session-message-delivery.ts`): it joins the transcript
 * and the model's history as a user-role row without starting a run, so the
 * chat reads it when its next run begins. History only grows at its end — a
 * cold chat has no history yet and builds it from the stored row.
 */
import type { AgentStore } from "../store/agent-store.js";
import type { SessionMessageOrigin } from "../../contracts/store-message.js";
import type { ComposerQueueItem } from "../composer/composer-queue.js";
import type { ControllerSessionState } from "../controller/agent-controller-session-state.js";
import { noteUntrustedProse } from "../provenance/semantic-provenance.js";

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

/**
 * The harness's own note to an idle chat (a request it sent ended without a
 * reply): a notice row the user reads in their language, and `text` appended to
 * the model's history as a user-role message — never a message from a peer.
 */
export function recordHarnessNote(
  store: AgentStore,
  session: ControllerSessionState,
  notice: NonNullable<ComposerQueueItem["notice"]>,
  text: string
): void {
  store.applyNotice(notice.kind, notice.args as never, undefined, text);
  const orchestrators = new Set([session.sessionOrchestrator, session.currentOrchestrator]);
  for (const orchestrator of orchestrators) {
    orchestrator?.appendHistoryMessage({ role: "user", content: text });
  }
}
