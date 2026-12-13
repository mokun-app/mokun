/**
 * The session catalogs of the sidebar: which list is read (one workspace's chats, or the Chat tab's
 * every-project tree), its refresh, and the focus sync from runtime snapshots.
 */

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import {
  INITIAL_SESSION_STORE,
  catalogReplaced,
  sessionSelected,
  type SessionStoreState
} from "../application/session-store.js";
import { isRecord } from "../domain/is-record.js";

/** The catalog a list reads: one workspace's chats, or (the Chat tab's tree) every chat project's. */
type CatalogScope = "focused" | "all";
type Catalogs = Record<CatalogScope, SessionStoreState>;

const INITIAL_CATALOGS: Catalogs = { focused: INITIAL_SESSION_STORE, all: INITIAL_SESSION_STORE };

/**
 * `chatTree`: the Chat tab lists every chat project (`listSessions({ scope: "all" })`).
 * Code and the Design tab keep the param-less list; the two catalogs are kept apart, so a
 * refresh of one never replaces the other, and every local change applies to both.
 */
export function useSessionCatalogs(chatStore: ChatStore, view: ShellChatView, chatTree: boolean) {
  const [catalogs, setCatalogs] = useState<Catalogs>(INITIAL_CATALOGS);
  const scope: CatalogScope = chatTree ? "all" : "focused";
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const sessions = catalogs[scope];
  const setSessions = useCallback((update: SetStateAction<SessionStoreState>): void => {
    const apply = (prev: SessionStoreState): SessionStoreState =>
      typeof update === "function" ? update(prev) : update;
    setCatalogs((prev) => ({ focused: apply(prev.focused), all: apply(prev.all) }));
  }, []);

  const refreshSessions = useCallback(async (): Promise<void> => {
    const requested = scopeRef.current;
    const outcome = await chatStore.executeRaw(
      "listSessions",
      requested === "all" ? { scope: "all" } : undefined
    );
    if (
      outcome.kind !== "ok" ||
      !isRecord(outcome.result) ||
      !Array.isArray(outcome.result.sessions)
    ) {
      return;
    }
    const listed: unknown = outcome.result.sessions;
    setCatalogs((prev) => ({ ...prev, [requested]: catalogReplaced(prev[requested], listed) }));
  }, [chatStore]);

  // The Chat tab and the Design tab share one connection but read different lists: a switch
  // between them lists again (a connect lists on its own).
  const listedScope = useRef(scope);
  const ready = view.connection === "ready";
  useEffect(() => {
    if (listedScope.current === scope) return;
    listedScope.current = scope;
    // An unreachable runtime is the connection's to report; the next connect lists again.
    if (ready) void refreshSessions().catch(() => undefined);
  }, [scope, ready, refreshSessions]);

  // The runtime creates and updates chats itself (a first send from an empty
  // composer); its `sessionListUpdated` frame re-reads the catalog once.
  const listRevision = view.sessionListRevision;
  useEffect(() => {
    if (listRevision > 0) void refreshSessions();
  }, [listRevision, refreshSessions]);

  // The focused chat re-syncs selection from snapshots (focus moved
  // elsewhere, restores); explicit actions below set it optimistically first.
  useEffect(() => {
    if (view.focusedSessionId !== null) {
      const focusedId: string = view.focusedSessionId;
      setSessions((prev) => sessionSelected(prev, focusedId));
    }
  }, [view.focusedSessionId]);

  return { sessions, setSessions, refreshSessions };
}
