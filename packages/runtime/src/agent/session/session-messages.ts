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
import { SESSION_MESSAGE_ENVELOPE_HEAD } from "./session-message-origin.js";
import type { AgentStore } from "../store/agent-store.js";
import type {
  AgentState,
  RunOutcome,
  SessionMessageIntent,
  SessionMessageOrigin,
  StoreMessage
} from "../store/agent-store-types.js";
import type { ComposerQueueItem } from "../composer/composer-queue.js";
import {
  deliverHarnessNotice,
  deliverSessionMessage,
  watchRequestRun,
  type SessionDelivery
} from "./session-message-delivery.js";
import { chatStatus, sessionActivityOf, type ChatStatus } from "./session-activity.js";
import { neutralizeControlMarkers } from "../provenance/control-marker-neutralizer.js";
import type { SessionExportMessage } from "./session-export.js";
import { renderTranscriptText } from "./session-transcript-text.js";
import {
  deriveSessionTitle,
  resolvePersistedSessionTitle,
  sessionTitleIsDerived
} from "./session-title.js";
import type { SessionMeta } from "./session-list-store.js";
import type { SendComposerOptions } from "../composer/send-composer.js";
import { truncate } from "../../utils/text-utils.js";
import { asRecord } from "../../utils/unknown-record.js";

/**
 * Messages one chain may carry before the next send is refused; the refusal text names it.
 * @provenance contract
 */
export const MAX_SESSION_MESSAGE_HOPS = 6;
// @provenance contract the refusal text names it
export const MAX_SESSION_MESSAGE_CHARS = 16_000;
// @provenance contract default of the list_sessions limit schema
const DEFAULT_LIST_LIMIT = 20;
// @provenance contract maximum of the list_sessions limit schema
const MAX_LIST_LIMIT = 50;
/** @provenance design */
const DEFAULT_READ_TURNS = 20;
/** @provenance cap */
const MAX_READ_TURNS = 100;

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

export interface SessionPeer {
  sessionId: string;
  title: string;
  status: ChatStatus;
  /** Live in this runtime now; a saved chat is reopened by a message. */
  live: boolean;
  /** Shown in the app window. */
  focused?: true;
  updatedAt?: string;
  /** The latest request there — what it is working on. */
  lastRequest?: string;
  /** Files it wrote lately in this checkout: look here before writing the same ones. */
  recentFiles?: string[];
  /** When those writes began. */
  recentFilesSince?: string;
}

/** A message of either shape: a store row (`text`, `fromSession`) or a provider history message (`content`). */
export interface SessionSourcedProbe {
  role: string;
  text?: string;
  content?: unknown;
  fromSession?: unknown;
}

/**
 * True for a user-role message another conversation sent. The structured
 * sender decides when the row has one; a provider history message carries only
 * the envelope the renderer writes.
 */
export function isSessionSourced(message: SessionSourcedProbe): boolean {
  if (message.role !== "user") return false;
  if (message.fromSession) return true;
  const text = typeof message.content === "string" ? message.content : message.text;
  return typeof text === "string" && text.trimStart().startsWith(SESSION_MESSAGE_ENVELOPE_HEAD);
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

export function listSessionPeers(
  host: SessionMessagingHost,
  input: { query?: string; limit?: number } = {}
): SessionPeer[] {
  const limit = Math.max(
    1,
    Math.min(MAX_LIST_LIMIT, Math.floor(input.limit ?? DEFAULT_LIST_LIMIT))
  );
  const saved = host.savedSessions();
  const savedById = new Map(saved.map((meta) => [meta.id, meta]));
  const live = host.liveSessions().filter(({ state }) => state.sessionId !== host.sessionId);
  const liveIds = new Set(live.map(({ state }) => state.sessionId));
  const peers: SessionPeer[] = live.map(({ state, focused }) => {
    const meta = savedById.get(state.sessionId);
    const lastRequest = latestRequest(state.messages);
    const writes = host.recentWrites?.(state.sessionId);
    return {
      sessionId: state.sessionId,
      title: titleOf(meta, state.messages),
      status: chatStatus(sessionActivityOf(state)),
      live: true,
      ...(focused ? { focused: true as const } : {}),
      ...(meta ? { updatedAt: new Date(meta.updatedAt).toISOString() } : {}),
      ...(lastRequest ? { lastRequest } : {}),
      ...(writes
        ? { recentFiles: writes.files, recentFilesSince: new Date(writes.since).toISOString() }
        : {})
    };
  });
  // Busy ones first: a running teammate is what a coordinator looks for.
  peers.sort((a, b) => statusRank(a.status) - statusRank(b.status));
  const rest = saved
    .filter(
      (meta) =>
        meta.id !== host.sessionId &&
        !liveIds.has(meta.id) &&
        meta.messageCount > 0 &&
        meta.archivedAt === undefined
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((meta): SessionPeer => ({
      sessionId: meta.id,
      title: titleOf(meta, []),
      status: "idle",
      live: false,
      updatedAt: new Date(meta.updatedAt).toISOString()
    }));
  const needle = input.query?.trim().toLowerCase();
  const all = [...peers, ...rest];
  const matching = needle
    ? all.filter((peer) => `${peer.title} ${peer.lastRequest ?? ""}`.toLowerCase().includes(needle))
    : all;
  return matching.slice(0, limit);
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
  const selfTitle = ownTitleOf(
    saved.find((meta) => meta.id === host.sessionId),
    self.messages
  );
  const origin: SessionMessageOrigin = {
    sessionId: host.sessionId,
    ...(selfTitle ? { title: selfTitle } : {}),
    intent,
    hop
  };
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

/** Rows in `messages` that session `from` sent. */
function repliesFrom(messages: ReadonlyArray<{ fromSession?: unknown }>, from: string): number {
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
function reportUnansweredRequest(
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
function reportWaitingRequest(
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

export type SessionReadResult =
  | {
      ok: true;
      sessionId: string;
      title: string;
      status: ChatStatus;
      live: boolean;
      /** Visible turns the transcript shows, and the ones before / after them it leaves out. */
      shownTurns: number;
      omittedEarlierTurns: number;
      omittedLaterTurns: number;
      transcript: string;
    }
  | { ok: false; code: "empty" | "self" | "not_found"; error: string };

/**
 * A peer's visible transcript for the model: newest turns, `skipTurns` set
 * aside to page back, within `maxChars`. Reaches exactly what `open` reaches.
 */
export function readSessionTranscript(
  host: SessionMessagingHost,
  input: { sessionId: string; lastTurns?: number; skipTurns?: number; maxChars: number }
): SessionReadResult {
  const sessionId = input.sessionId.trim();
  if (!sessionId) return { ok: false, code: "empty", error: "No session id given." };
  if (sessionId === host.sessionId) {
    return {
      ok: false,
      code: "self",
      error: "That is this conversation's own id; its transcript is already in context."
    };
  }
  const peek = host.peek(sessionId);
  if (!peek) {
    return {
      ok: false,
      code: "not_found",
      error: `No conversation with id ${sessionId}. List the other sessions for their ids.`
    };
  }
  const rendered = renderTranscriptText(peek.messages, {
    lastTurns: Math.max(
      1,
      Math.min(MAX_READ_TURNS, Math.floor(input.lastTurns ?? DEFAULT_READ_TURNS))
    ),
    maxChars: input.maxChars,
    ...(input.skipTurns !== undefined ? { skipTurns: input.skipTurns } : {})
  });
  return {
    ok: true,
    sessionId,
    title: titleOf(
      host.savedSessions().find((meta) => meta.id === sessionId),
      peek.messages
    ),
    status: peek.state ? chatStatus(sessionActivityOf(peek.state)) : "idle",
    live: peek.state !== undefined,
    shownTurns: rendered.shownTurns,
    omittedEarlierTurns: rendered.omittedTurns,
    omittedLaterTurns: rendered.omittedLaterTurns,
    transcript: rendered.text
  };
}

/** Title of a conversation that has none yet; the listing result carries it as is. */
export const UNTITLED_SESSION = "(untitled)";

function titleOf(
  meta: SessionMeta | undefined,
  messages: ReadonlyArray<{ role?: string; text?: string }>
): string {
  const title =
    meta?.title?.trim() ||
    resolvePersistedSessionTitle({
      messages: messages.map(({ role, text }) => ({ role: role ?? "", text: text ?? "" }))
    });
  return truncate(title?.replace(/\s+/g, " ") ?? "", 80, "") || UNTITLED_SESSION;
}

/**
 * The title the user or the model gave a conversation — what a receiver may
 * read as its name. A title that is only the first prompt cut short is user
 * text (often an imperative), so it is no name: the envelope carries the id.
 */
function ownTitleOf(
  meta: SessionMeta | undefined,
  messages: ReadonlyArray<{ role?: string; text?: string }>
): string | undefined {
  const title = meta?.title?.trim();
  if (!title) return undefined;
  const turns = messages.map(({ role, text }) => ({ role: role ?? "", text: text ?? "" }));
  if (sessionTitleIsDerived(title, turns)) return undefined;
  return truncate(title.replace(/\s+/g, " "), 80, "") || undefined;
}

function latestRequest(messages: readonly StoreMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "user" && message.text.trim()) return deriveSessionTitle(message.text);
  }
  return undefined;
}

function statusRank(status: ChatStatus): number {
  return status === "running" ? 0 : status === "waiting_for_user" ? 1 : status === "failed" ? 2 : 3;
}
