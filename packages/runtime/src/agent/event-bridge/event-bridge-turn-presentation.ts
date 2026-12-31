/**
 * Live rail <-> store handoff for `AgentEventBridge`: draining the tracker into
 * a finished turn presentation, persisting it onto the answering assistant,
 * splitting it at a steer, seeding it from the transcript and cancelling its
 * in-flight rows. Each function takes the store / tracker it works on.
 */
import { outlineStamp } from "../presentation/conversation-outline.js";
import type { AgentStore } from "../store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  buildDeliverableFiles,
  openTurnMessages
} from "../presentation/build-deliverable-files.js";
import {
  collapseOpenTurnRails,
  foldRunFiles,
  withRunNetChanges,
  type RunNetChangesReader
} from "../presentation/turn-rail-owner.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { stepPhrasesOf } from "../presentation/live-step-fields.js";
import {
  type LiveTurnTracker,
  type LiveTurnSeedEntry,
  buildToolPresentation,
  finalizeTurnPresentation,
  type LiveTurnPresentation
} from "../presentation/index.js";

export type TurnTerminalPhase = "completed" | "cancelled";

/** Finalize in-flight tool calls as cancelled across lifecycle, transcript, and live rail. */
export function cancelInFlightToolRows(
  store: AgentStore,
  tracker: LiveTurnTracker,
  toolCallArgs: Map<string, Record<string, unknown>>,
  summary: string
): string[] {
  const activeRecords = store
    .getState()
    .toolCallRecords.filter((record) => record.status === "created" || record.status === "running");
  const cancelledAt = Date.now();
  const cancelledIds = tracker.cancelInFlightTools(summary);
  for (const record of activeRecords) {
    store.applyToolCallLifecycle({
      type: "cancelled",
      id: record.id,
      result: summary,
      error: summary,
      at: cancelledAt
    });
    const message = store
      .getState()
      .messages.find(
        (candidate) => candidate.role === "tool" && candidate.toolCallId === record.id
      );
    const args = toolCallArgs.get(record.id) ?? parseNormalizedToolArguments(record.arguments);
    const presentation = buildToolPresentation({
      toolName: record.toolName,
      args,
      phase: "cancelled",
      ...(message?.presentation?.argsPreview
        ? { argsPreview: message.presentation.argsPreview }
        : {}),
      startedAt: record.startedAt ?? record.createdAt,
      completedAt: cancelledAt
    });
    store.updateToolPresentationByCallId(record.id, { presentation });
    toolCallArgs.delete(record.id);
  }
  store.setLiveTurnPresentation(tracker.getPresentation());
  return [...new Set([...cancelledIds, ...activeRecords.map((record) => record.id)])];
}

/**
 * Drain the live tracker into a finished turn presentation (or null when empty).
 * Used for atomic handoff on final assistant commit — caller persists in the
 * same store update that flips `generating` false.
 */
export function consumeFinishedTurnPresentation(
  tracker: LiveTurnTracker,
  messages: readonly StoreMessage[],
  reasoning?: string,
  terminalPhase: TurnTerminalPhase = "completed"
): LiveTurnPresentation | null {
  tracker.completeThinking(reasoning);
  const snapshot = tracker.clear();
  if (!snapshot || snapshot.steps.length === 0) return null;
  const finished = finalizeTurnPresentation(snapshot, terminalPhase);
  const deliverableFiles = buildDeliverableFiles(openTurnMessages(messages));
  return deliverableFiles ? { ...finished, deliverableFiles } : finished;
}

/** The last assistant row of the open user turn (after the latest user bubble). */
function openTurnAssistant(messages: readonly StoreMessage[]): StoreMessage | undefined {
  return openTurnMessages(messages).findLast((message) => message.role === "assistant");
}

/** Persist live steps onto the turn-final assistant, then clear live state. */
function persistFinishedTurnPresentation(
  store: AgentStore,
  tracker: LiveTurnTracker,
  assistantId: string | null,
  reasoning: string | undefined,
  terminalPhase: TurnTerminalPhase
): void {
  const turnPresentation = consumeFinishedTurnPresentation(
    tracker,
    store.getState().messages,
    reasoning,
    terminalPhase
  );
  if (!turnPresentation) {
    if (store.getState().liveTurnPresentation != null) {
      store.setLiveTurnPresentation(null);
      store.clearToolCallRecords();
    }
    return;
  }
  if (!assistantId) {
    // No answer row in this turn: an earlier turn's is never the target. The rail stays
    // live until the next user message; the turn's tool rows are what is stored.
    store.setLiveTurnPresentation(turnPresentation);
    return;
  }
  // Atomic: patch + clear live in one setState so the rail never blanks.
  store.finishLiveTurnPresentation(assistantId, turnPresentation);
}

/** Persist live steps onto the turn-final assistant at user-submit completion. */
export function finalizeUserTurnPresentation(
  store: AgentStore,
  tracker: LiveTurnTracker,
  terminalPhase: TurnTerminalPhase,
  netChanges?: RunNetChangesReader
): void {
  const committedAssistant = openTurnAssistant(store.getState().messages);
  persistFinishedTurnPresentation(
    store,
    tracker,
    committedAssistant?.id ?? null,
    committedAssistant?.reasoning,
    terminalPhase
  );
  // An answer the run went on past holds a rail the final one repeats. Folded only now:
  // until the run ends the last answer can still be retracted, rail and all.
  const { messages } = store.getState();
  const folded = foldRunFiles(collapseOpenTurnRails(messages));
  const settled = netChanges ? withRunNetChanges(folded, netChanges) : folded;
  if (settled !== messages) store.setState((prev) => ({ ...prev, messages: settled }));
}

/**
 * A steered user message joins the run at a turn boundary: the steps so far
 * belong above it. Drain the live rail into a finished segment for the last
 * assistant message of the current turn (after the latest user bubble) and
 * return it for the store's atomic steer insert. Undefined when there is no
 * such assistant — the rail then stays live instead of attaching to an
 * older turn's answer.
 */
export function splitLiveTurnBeforeSteer(
  store: AgentStore,
  tracker: LiveTurnTracker
): { assistantId: string; turnPresentation: LiveTurnPresentation } | undefined {
  const messages = store.getState().messages;
  const assistantId = openTurnAssistant(messages)?.id;
  if (!assistantId) return undefined;
  const turnPresentation = consumeFinishedTurnPresentation(tracker, messages);
  return turnPresentation ? { assistantId, turnPresentation } : undefined;
}

/**
 * The open user turn as rail seed entries, in transcript order: the rail a
 * turn handed off to an assistant (`turnPresentation`), that assistant's
 * prose, later prose and tools. The tracker starts from these whenever it
 * starts mid-turn, so a rail is never rebuilt from tools alone — prose left
 * off it renders below the whole rail, under the tools that followed it.
 */
export function openTurnTranscriptSeed(store: AgentStore): LiveTurnSeedEntry[] {
  const messages = store.getState().messages;
  let lastUserIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") {
      lastUserIndex = i;
      break;
    }
  }
  if (lastUserIndex < 0) return [];
  const entries: LiveTurnSeedEntry[] = [];
  for (let i = lastUserIndex + 1; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.role === "assistant") {
      const segment = message.turnPresentation?.steps;
      if (segment && segment.length > 0) entries.push({ kind: "segment", steps: segment });
      if (message.text.trim())
        entries.push({ kind: "answer", text: message.text, messageId: message.id });
      continue;
    }
    if (message.role !== "tool" && !message.toolName) continue;
    const toolCallId = message.toolCallId?.trim();
    const toolName = message.toolName?.trim();
    if (!toolCallId || !toolName) continue;
    const mp = message.presentation;
    // A call still under way is no history: its own events open its step.
    if (mp?.phase === "running" || mp?.phase === "pending") continue;
    entries.push({
      kind: "tool",
      toolCallId,
      toolName,
      ...(message.isError === true ? { isError: true } : {}),
      ...(mp
        ? {
            presentation: {
              ...outlineStamp(mp),
              title: mp.title,
              summary: mp.summary,
              ...(mp.subtitle ? { subtitle: mp.subtitle } : {}),
              ...stepPhrasesOf(mp.phrases),
              ...(mp.icon ? { icon: mp.icon } : {}),
              ...(mp.targetPath ? { targetPath: mp.targetPath } : {}),
              ...(mp.targetPaths ? { targetPaths: mp.targetPaths } : {}),
              ...(mp.command ? { command: mp.command } : {}),
              ...(mp.program ? { program: mp.program } : {}),
              ...(mp.outcome ? { outcome: mp.outcome } : {}),
              ...(mp.tone ? { tone: mp.tone } : {}),
              ...(mp.additions !== undefined ? { additions: mp.additions } : {}),
              ...(mp.deletions !== undefined ? { deletions: mp.deletions } : {}),
              ...(mp.fileChanges ? { fileChanges: mp.fileChanges } : {})
            }
          }
        : {}),
      startedAt: mp?.startedAt ?? message.createdAt,
      ...(mp?.completedAt !== undefined ? { completedAt: mp.completedAt } : {})
    });
  }
  return entries;
}
