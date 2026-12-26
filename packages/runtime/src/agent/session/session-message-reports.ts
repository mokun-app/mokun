// What the sender of a request is told when no reply comes, or not yet.
import { asRecord } from "../../utils/unknown-record.js";
import type { RunOutcome } from "../../contracts/agent-state.js";
import type { SessionMessagingHost } from "./session-messages.js";
import type { ComposerQueueItem } from "../composer-queue.js";
import { deliverHarnessNotice } from "./session-message-delivery.js";

/** Rows in `messages` that session `from` sent. */
export function repliesFrom(
  messages: ReadonlyArray<{ fromSession?: unknown }>,
  from: string
): number {
  return messages.filter((message) => asRecord(message.fromSession)?.sessionId === from).length;
}

const OUTCOME_PHRASE: Record<RunOutcome, string> = {
  completed: "its run finished",
  blocked: "its run was blocked",
  failed: "its run failed",
  cancelled: "its run was stopped"
};

const WAITING_PHRASE = {
  permission: "a permission ask the user has not answered",
  answer: "a question the user has not answered"
} as const;

/**
 * The harness tells the sender how its request went: a notice the user reads in
 * their language plus a sentence for the model — never a message that looks
 * like it came from the receiving chat. It starts no run.
 */
function noteSender(
  host: SessionMessagingHost,
  notice: NonNullable<ComposerQueueItem["notice"]>,
  text: string
): void {
  const endpoint = host.open(host.sessionId);
  if (!endpoint) return;
  try {
    deliverHarnessNotice(endpoint, notice, text);
  } finally {
    endpoint.release?.();
  }
}

/** What the sender's notices call the receiving chat: its real title, else its id. */
interface RequestParty {
  to: string;
  title: string | undefined;
}

/**
 * The request's run ended and the receiver sent nothing back: the sender is told
 * once — an unanswered request is never silence.
 */
export function reportUnansweredRequest(
  host: SessionMessagingHost,
  input: RequestParty & { outcome: RunOutcome | undefined; repliesBefore: number }
): void {
  const peek = host.peek(host.sessionId);
  if (peek && repliesFrom(peek.messages, input.to) > input.repliesBefore) return;
  const how = input.outcome ? OUTCOME_PHRASE[input.outcome] : "its run ended";
  noteSender(
    host,
    {
      kind: "session_request_unanswered",
      args: { chat: input.title ?? input.to, reason: input.outcome ?? "ended" }
    },
    `Session ${input.to} sent no reply to your request: ${how}. ` +
      "Read the session to see what it did, or ask again."
  );
}

/** The receiver's run stopped on the user: it ends only when they answer, so the sender hears it now. */
export function reportWaitingRequest(
  host: SessionMessagingHost,
  input: RequestParty & { waitingFor: "permission" | "answer" }
): void {
  noteSender(
    host,
    {
      kind: "session_request_waiting",
      args: { chat: input.title ?? input.to, reason: input.waitingFor }
    },
    `Session ${input.to} is working on your request but waits on ${WAITING_PHRASE[input.waitingFor]}. ` +
      "Nothing moves until the user answers there."
  );
}
