// ── `mokun exec --output-format stream-json` ───────────────────────────────
// One line per message of the run, written once the message is final.
import { authoredAnswerText, type StoreMessage } from "@mokun/runtime";

import type { SessionScope } from "./gui/session-scope.js";

const TERMINAL_TOOL_PHASES = new Set(["completed", "failed", "cancelled"]);

/**
 * A message is final once nothing will change it: a tool step when its result
 * is attached (terminal presentation phase — with parallel calls a placeholder
 * can stop being the last message long before its result lands), anything else
 * once a later message exists. `all` (run end) settles everything.
 */
function isSettled(message: StoreMessage, isLast: boolean, all: boolean): boolean {
  if (all) return true;
  if (message.role === "tool" && message.presentation) {
    return TERMINAL_TOOL_PHASES.has(message.presentation.phase);
  }
  return !isLast;
}

function messageSignature(message: StoreMessage): string {
  return JSON.stringify([
    authoredAnswerText(message),
    message.isError,
    message.presentation?.phase
  ]);
}

/**
 * stream-json lines for the messages that are final now. Each line carries the
 * message `id`; if a message already written changes afterwards (a late edit
 * in place), it is written again with the same id — consumers key by id and
 * the later line wins.
 */
export function settledMessageLines(
  messages: readonly StoreMessage[],
  emitted: Map<string, string>,
  all: boolean
): unknown[] {
  const lines: unknown[] = [];
  messages.forEach((message, index) => {
    if (!isSettled(message, index === messages.length - 1, all)) return;
    const signature = messageSignature(message);
    const previous = emitted.get(message.id);
    if (previous === signature) return;
    emitted.set(message.id, signature);
    lines.push({
      type: "message",
      id: message.id,
      role: message.role,
      text: authoredAnswerText(message),
      ...(message.toolName ? { tool_name: message.toolName } : {}),
      ...(message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
      ...(message.isError !== undefined ? { is_error: message.isError } : {}),
      ...(previous !== undefined ? { update: true } : {})
    });
  });
  return lines;
}

/** stream-json: one line per final message of this run. */
export function streamMessages(scope: SessionScope, write: (line: unknown) => void): () => void {
  // A resumed conversation's earlier messages are not part of this run.
  const emitted = new Map<string, string>(
    scope.store.getState().messages.map((message) => [message.id, messageSignature(message)])
  );
  const flush = (all: boolean) => {
    for (const line of settledMessageLines(scope.store.getState().messages, emitted, all)) {
      write(line);
    }
  };
  const unsubscribe = scope.store.subscribe(() => flush(false));
  return () => {
    unsubscribe();
    flush(true);
  };
}
