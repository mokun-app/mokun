// The other chats a session can message.
import { type ChatStatus, chatStatus, sessionActivityOf } from "./session-activity.js";
import type { SessionMessagingHost } from "./session-messages.js";
import { titleOf } from "./session-message-titles.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { deriveSessionTitle } from "../../sessions/session-title.js";

// @provenance contract default of the list_sessions limit schema
const DEFAULT_LIST_LIMIT = 20;

// @provenance contract maximum of the list_sessions limit schema
const MAX_LIST_LIMIT = 50;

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
