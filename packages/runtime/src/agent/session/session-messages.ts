/**
 * Conversation ↔ conversation messages (`list_sessions` / `send_session_message`
 * / `read_session`).
 *
 * Several conversations run in one runtime at once (`SessionHost`). One may
 * tell or ask another something — like a teammate's chat. The sender declares
 * what the message is (`intent`: inform / request / reply) and delivery follows
 * that (`session-message-delivery.ts`): a running target reads it at its next
 * turn boundary (a steered composer-queue item, through the same
 * `UserPromptSubmit` hook as a user's steer); an idle or saved one starts a run
 * for a request or reply, opened in the background when it is not live, and
 * only keeps a note for an FYI. Fire-and-forget: the sender never waits (one
 * local KV slot serves one run at a time); the answer comes back as a message
 * of its own, or — when the receiver's run ends without one — as a note. `read_session` is the other
 * direction of the same reach: a peer's visible transcript, read-only, from the
 * host's `peek` (the scope `open` enforces) through the one transcript
 * renderer, so what a peer printed — its errors included — can be seen.
 *
 * Authority: a session's message is foreign input — it informs, it never
 * instructs as the user. The stored row and the queue item carry the structured
 * sender (`fromSession`); the text reaching the model carries an envelope that
 * names the sender and says it is not the user. `isSessionSourced` is the one
 * predicate every consumer of "the user's message" asks (task brief, resume
 * prompt, trusted-text whitelists of the provenance guards), and the delivered
 * text enters the receiving run's untrusted-content ledger
 * (`noteUntrustedProse`). The receiving run keeps its own permission
 * rules — a message grants nothing.
 *
 * Livelock: every message carries the chain's hop count. A conversation's hop
 * is that of its latest user-role row (0 when the user wrote it), so a user
 * message resets the chain and two agents thanking each other stop at
 * `MAX_SESSION_MESSAGE_HOPS`.
 */
import { SESSION_MESSAGE_ENVELOPE_HEAD } from "../provenance/session-sourced.js";
import type { AgentStore } from "../store/agent-store.js";
import type { AgentState, RunOutcome } from "../../contracts/agent-state.js";
import type {
  SessionMessageIntent,
  SessionMessageOrigin,
  StoreMessage
} from "../../contracts/store-message.js";
import type { ComposerQueueItem } from "../composer-queue.js";
import {
  deliverSessionMessage,
  watchRequestRun,
  type SessionDelivery
} from "./session-message-delivery.js";
import { chatStatus, sessionActivityOf, type ChatStatus } from "./session-activity.js";
import { neutralizeControlMarkers } from "../../utils/control-marker-neutralizer.js";
import type { SessionExportMessage } from "../../sessions/session-export.js";
import type { SessionMeta } from "../../sessions/session-list-store.js";
import type { SendComposerOptions } from "../send-composer-options.js";
import {
  repliesFrom,
  reportUnansweredRequest,
  reportWaitingRequest
} from "./session-message-reports.js";
import { titleOf, ownTitleOf } from "./session-message-titles.js";

/**
 * Messages one chain may carry before the next send is refused; the refusal text names it.
 * @provenance contract
 */
export const MAX_SESSION_MESSAGE_HOPS = 6;
// @provenance contract the refusal text names it
export const MAX_SESSION_MESSAGE_CHARS = 16_000;

export interface SessionMessageController {
  enqueueComposerFollowUp(item: ComposerQueueItem): void;
  /** Keeps an FYI in an idle chat's transcript and history without a run. */
  noteSessionMessage(text: string, origin: SessionMessageOrigin): void;
  /** Keeps the harness's own note in an idle chat (a notice row, plus `text` for the model) without a run. */
  noteHarnessNotice(notice: NonNullable<ComposerQueueItem["notice"]>, text: string): void;
  sendComposer(input: string, options?: SendComposerOptions): Promise<void>;
}

export interface SessionMessageEndpoint {
  sessionId: string;
  store: AgentStore;
  controller: SessionMessageController;
  /** Lets go of a chat opened only for this message (idle policy applies after). */
  release?: () => void;
}

/** What the runtime host offers one conversation (the sender). */
export interface SessionMessagingHost {
  readonly sessionId: string;
  selfState(): AgentState;
  /** Every live conversation of this runtime, the sender included. */
  liveSessions(): Array<{ state: AgentState; focused: boolean }>;
  /** Saved conversations of this runtime's workspace. */
  savedSessions(): SessionMeta[];
  /** The live conversation, or a saved one opened in the background; null when unknown. */
  open(sessionId: string): SessionMessageEndpoint | null;
  /** What `open` reaches, read without opening it: its visible rows (live state, or the stored session). */
  peek(sessionId: string): SessionPeek | null;
  /**
   * The files a live conversation wrote lately (its running and its latest
   * finished run), when it shares this chat's checkout; null otherwise.
   */
  recentWrites?(sessionId: string): SessionWrites | null;
}

export interface SessionWrites {
  files: string[];
  /** When the older of the two runs began, ms. */
  since: number;
}

export interface SessionPeek {
  messages: readonly SessionExportMessage[];
  /** Set when the conversation is live in this runtime. */
  state?: AgentState;
}

/** The chain position of a conversation: its latest user-role row's hop (user → 0). */
export function sessionMessageHop(messages: readonly StoreMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== "user") continue;
    return message.fromSession?.hop ?? 0;
  }
  return 0;
}

/** What the receiver is told to do with a message, by what the sender declared. */
function envelopeFooter(origin: SessionMessageOrigin): string {
  const sender = "Sent by that session's agent, not by the user.";
  if (origin.hop >= MAX_SESSION_MESSAGE_HOPS && origin.intent !== "inform") {
    return `[${sender} This exchange reached its message limit — answer here in this chat, not to the session.]`;
  }
  switch (origin.intent) {
    case "inform":
      return `[${sender} For your information only: nothing is asked of you. Do not reply; use it where it touches your own work.]`;
    case "reply":
      return `[${sender} It answers a request you sent. No answer is expected.]`;
    case "request":
      return `[${sender} It asks you for work; this chat's own permissions apply as to any task. Answer by sending a reply to session "${origin.sessionId}".]`;
    default:
      return `[${sender} If it needs an answer, reply by sending a message to session "${origin.sessionId}".]`;
  }
}

/** Model-facing text of a message: sender envelope, body, what the sender expects. */
export function renderSessionMessage(body: string, origin: SessionMessageOrigin): string {
  const from = origin.title
    ? `"${origin.title}" (session ${origin.sessionId})`
    : `session ${origin.sessionId}`;
  return [
    `${SESSION_MESSAGE_ENVELOPE_HEAD} ${from}]`,
    neutralizeControlMarkers(body.trim()),
    envelopeFooter(origin)
  ].join("\n\n");
}

const SESSION_MESSAGE_INTENTS: readonly SessionMessageIntent[] = ["inform", "request", "reply"];

export function parseSessionMessageIntent(value: unknown): SessionMessageIntent | undefined {
  const token = typeof value === "string" ? value.trim().toLowerCase() : "";
  return SESSION_MESSAGE_INTENTS.find((intent) => intent === token);
}

export type SessionMessageSendResult =
  | {
      ok: true;
      to: string;
      title: string;
      intent: SessionMessageIntent;
      delivery: SessionDelivery;
      /** The target's status when the message arrived. */
      status: ChatStatus;
      hop: number;
      /** Files both this chat and the target wrote lately: the overlap to settle before either writes again. */
      overlappingFiles?: string[];
    }
  | {
      ok: false;
      code: "empty" | "too_long" | "self" | "not_found" | "hop_limit" | "intent_required";
      error: string;
    };

export const SESSION_MESSAGE_INTENT_ERROR =
  'Say what the message is with intent: "inform" (nothing is asked of the other session; it starts no run), ' +
  '"request" (asks it to do work; it starts one) or "reply" (answers a request it sent you).';

/** Delivers the message; a request that starts or joins a run reports back when it goes unanswered or waits. */
function deliverAndWatchRequest(
  host: SessionMessagingHost,
  target: SessionMessageEndpoint,
  message: {
    to: string;
    text: string;
    delivered: SessionMessageOrigin;
    intent: NonNullable<ReturnType<typeof parseSessionMessageIntent>>;
    self: ReturnType<SessionMessagingHost["selfState"]>;
    targetMeta: ReturnType<SessionMessagingHost["savedSessions"]>[number] | undefined;
    state: ReturnType<SessionMessageEndpoint["store"]["getState"]>;
  }
) {
  const { to, text, delivered, intent, self, targetMeta, state } = message;
  const repliesBefore = repliesFrom(self.messages, to);
  const report = (outcome: RunOutcome | undefined): void =>
    reportUnansweredRequest(host, {
      to,
      title: ownTitleOf(targetMeta, state.messages),
      outcome,
      repliesBefore
    });
  const { delivery, queuedId, sent } = deliverSessionMessage(target, text, delivered);
  if (intent === "request" && delivery !== "noted") {
    watchRequestRun(target.store, {
      queuedId,
      sent,
      onSettled: report,
      onWaiting: (waitingFor) =>
        reportWaitingRequest(host, {
          to,
          title: ownTitleOf(targetMeta, state.messages),
          waitingFor
        })
    });
  }
  return delivery;
}

/** Who the message is from, as the receiver reads it. */
function sessionMessageOrigin(
  sessionId: string,
  saved: ReturnType<SessionMessagingHost["savedSessions"]>,
  self: ReturnType<SessionMessagingHost["selfState"]>,
  intent: NonNullable<SessionMessageOrigin["intent"]>,
  hop: number
): SessionMessageOrigin {
  const selfTitle = ownTitleOf(
    saved.find((meta) => meta.id === sessionId),
    self.messages
  );
  return {
    sessionId: sessionId,
    ...(selfTitle ? { title: selfTitle } : {}),
    intent,
    hop
  };
}

export function sendSessionMessage(
  host: SessionMessagingHost,
  input: { to: string; message: string; intent?: unknown }
): SessionMessageSendResult {
  const to = input.to.trim();
  const body = input.message.trim();
  if (!body) return { ok: false, code: "empty", error: "The message is empty." };
  if (body.length > MAX_SESSION_MESSAGE_CHARS) {
    return {
      ok: false,
      code: "too_long",
      error: `The message has ${body.length} characters (max ${MAX_SESSION_MESSAGE_CHARS}). Put long material in a file and send its path.`
    };
  }
  // Never guessed: a wrong default either starts a run nobody asked for or drops a request.
  const intent = parseSessionMessageIntent(input.intent);
  if (!intent) return { ok: false, code: "intent_required", error: SESSION_MESSAGE_INTENT_ERROR };
  if (to === host.sessionId) {
    return { ok: false, code: "self", error: "That is this conversation's own id." };
  }
  const self = host.selfState();
  const hop = sessionMessageHop(self.messages) + 1;
  if (hop > MAX_SESSION_MESSAGE_HOPS) {
    return {
      ok: false,
      code: "hop_limit",
      error: `This exchange between sessions reached its limit of ${MAX_SESSION_MESSAGE_HOPS} messages. Answer in this chat; the user can continue it.`
    };
  }
  const target = host.open(to);
  if (!target) {
    return {
      ok: false,
      code: "not_found",
      error: `No conversation with id ${to}. List the other sessions for their ids.`
    };
  }
  const saved = host.savedSessions();
  const origin = sessionMessageOrigin(host.sessionId, saved, self, intent, hop);
  const text = renderSessionMessage(body, origin);
  const delivered: SessionMessageOrigin = {
    ...origin,
    body: neutralizeControlMarkers(body.trim())
  };
  const state = target.store.getState();
  const status = chatStatus(sessionActivityOf(state));
  const targetMeta = saved.find((meta) => meta.id === to);
  const title = titleOf(targetMeta, state.messages);
  const overlappingFiles = overlapOf(host.recentWrites?.(host.sessionId), host.recentWrites?.(to));
  try {
    const delivery = deliverAndWatchRequest(host, target, {
      to,
      text,
      delivered,
      intent,
      self,
      targetMeta,
      state
    });
    return {
      ok: true,
      to,
      title,
      intent,
      delivery,
      status,
      hop,
      ...(overlappingFiles.length > 0 ? { overlappingFiles } : {})
    };
  } finally {
    target.release?.();
  }
}

function overlapOf(
  mine: SessionWrites | null | undefined,
  theirs: SessionWrites | null | undefined
): string[] {
  if (!mine || !theirs) return [];
  const other = new Set(theirs.files);
  return mine.files.filter((file) => other.has(file));
}
