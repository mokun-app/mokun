/**
 * Every design's chats and their run status with unseen results folded in, for
 * the sidebar's marks on designs that are not open. Read again when a chat
 * starts, settles or finishes unseen.
 */

import { useEffect, useMemo, useState } from "react";

import { withUnseenCompletions, type SessionActivityMap } from "../application/session-activity.js";
import {
  catalogReplaced,
  INITIAL_SESSION_STORE,
  type SessionSummary
} from "../application/session-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import type { DesignSidebar } from "../features/design/DesignSidebarTree.js";
import { designSidebar } from "./design-sidebar.js";
import { isRecord } from "../domain/is-record.js";

const NO_CHATS: SessionSummary[] = [];

function useDesignChatCatalog(
  chatStore: Pick<ChatStore, "executeRaw">,
  view: ShellChatView,
  enabled: boolean
): { sessions: SessionSummary[]; activity: SessionActivityMap } {
  const unseen = view.stream.scalars.unseenCompletions;
  const activity = useMemo(
    () => withUnseenCompletions(view.sessionActivity, unseen),
    [view.sessionActivity, unseen]
  );
  const [sessions, setSessions] = useState(NO_CHATS);
  const ready = view.connection === "ready";
  const revision = view.sessionListRevision;
  const changes = Object.entries(activity)
    .map(([id, entry]) => `${id}=${entry.status}${entry.done ? "!" : ""}`)
    .sort()
    .join(",");
  useEffect(() => {
    if (!enabled || !ready) return;
    let current = true;
    void chatStore.executeRaw("listSessions", { scope: "all", includeDesigns: true }).then(
      (outcome) => {
        if (!current || outcome.kind !== "ok" || !isRecord(outcome.result)) return;
        setSessions(catalogReplaced(INITIAL_SESSION_STORE, outcome.result.sessions).sessions);
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [chatStore, enabled, ready, revision, changes]);
  return { sessions, activity };
}

/** The Design tab's sidebar with every design's chats in it; null outside the tab. */
export function useDesignSidebar(
  chatStore: Pick<ChatStore, "executeRaw">,
  view: ShellChatView,
  active: boolean,
  input: Omit<Parameters<typeof designSidebar>[0], "allChats">
): DesignSidebar | null {
  const allChats = useDesignChatCatalog(chatStore, view, active);
  return active ? designSidebar({ ...input, allChats }) : null;
}
