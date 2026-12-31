/**
 * Swift `MokunHitlNotificationBridge`: watches the focused chat's canonical
 * pending permission / user-input prompts and every live chat's runtime
 * `sessionActivity` row — the focused chat's prompt with its detail, a
 * background chat's new ask for that chat, and any chat's finished, failed or
 * blocked run. The runtime `notificationLevel` (mirrored in the chat prefs)
 * and focus decide what posts (`routeNotifications`): nothing for the chat on
 * screen while the window is focused, so losing focus re-posts the focused
 * chat's waiting prompt (Swift `didResignActive`); background asks already
 * posted. Gated by the `systemNotifications` capability; routing is the pure
 * `domain/attention-notifications.ts`.
 */

import { useEffect, useMemo, useRef } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import { newRunEndLedger, takeRunEndNotifications } from "../domain/agent-run-notifications.js";
import type { AgentRunEndView } from "../domain/agents.js";
import type { CapabilityState } from "../domain/capabilities.js";
import {
  DEFAULT_NOTIFICATION_LEVEL,
  EMPTY_ATTENTION_SNAPSHOT,
  attentionNotifications,
  pullRequestNotifications,
  backgroundAskNotifications,
  routeNotifications,
  runEndNotifications,
  type AttentionNotification,
  type AttentionSnapshot,
  type ChatTitleLookup,
  type NotificationLevel
} from "../domain/attention-notifications.js";
import { getChatAppearancePrefs } from "../features/chat/chat-appearance-prefs.js";
import { deliverSystemNotification } from "../infrastructure/tauri/notification-bridge.js";

export interface AttentionNotificationDeps {
  deliver: (notification: AttentionNotification) => Promise<void>;
  isAppActive: () => boolean;
  /** Runtime `notificationLevel`, read when an event fires. */
  level?: () => NotificationLevel;
}

const DEFAULT_DEPS: AttentionNotificationDeps = {
  deliver: deliverSystemNotification,
  isAppActive: () => typeof document === "undefined" || document.hasFocus(),
  level: () => getChatAppearancePrefs().notificationLevel
};

function send(
  deps: AttentionNotificationDeps,
  candidates: AttentionNotification[],
  appActive = deps.isAppActive()
): void {
  const level = (deps.level ?? DEFAULT_DEPS.level)?.() ?? DEFAULT_NOTIFICATION_LEVEL;
  for (const notification of routeNotifications(candidates, level, appActive)) {
    void deps.deliver(notification).catch(() => undefined);
  }
}

/** Catalog rows the notification copy names chats by. */
export type ChatTitleCatalog = ReadonlyArray<{ id: string; title: string | null }>;

/**
 * The settled unattended runs the statuses of the runtime in front and the background one list;
 * null while that runtime has not answered (its first answer is the baseline, an empty
 * placeholder must not be).
 */
export interface AgentRunEnds {
  /** The runtime serving the window, with a key naming which one (a chat space, a code workspace). */
  foreground: { source: string; ends: readonly AgentRunEnd[] } | null;
  /** The background chat-space runtime while a code project is in front. */
  background: readonly AgentRunEnd[] | null;
}

type AgentRunEnd = AgentRunEndView;

const NO_RUN_ENDS: AgentRunEnds = { foreground: null, background: null };

/** What in the chat in front waits for the person. */
function useAttentionSnapshot(view: ShellChatView): AttentionSnapshot {
  const permission = view.pendingPermission;
  const input = view.pendingUserInput;
  const sessionId = view.focusedSessionId;
  return useMemo<AttentionSnapshot>(
    () => ({
      permissionId: permission?.toolCallId ?? null,
      // A prompt without dialog text carries the bare tool name as its title.
      permissionTitle:
        permission && permission.presentation.title !== permission.toolName
          ? permission.presentation.title
          : null,
      userInputId: input?.id ?? null,
      userInputQuestion: input?.question ?? null,
      sessionId
    }),
    [
      permission?.toolCallId,
      permission?.toolName,
      permission?.presentation.title,
      input?.id,
      input?.question,
      sessionId
    ]
  );
}

export function useAttentionNotifications(
  view: ShellChatView,
  capability: CapabilityState,
  catalog: ChatTitleCatalog = [],
  deps: AttentionNotificationDeps = DEFAULT_DEPS,
  agentRuns: AgentRunEnds = NO_RUN_ENDS
): void {
  const enabled = capability.available;
  const sessionId = view.focusedSessionId;
  const activity = view.sessionActivity;
  const snapshot = useAttentionSnapshot(view);
  const previous = useRef<AttentionSnapshot>(snapshot);
  const current = useRef(snapshot);
  current.current = snapshot;
  const previousActivity = useRef(activity);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const titleRef = useRef<ChatTitleLookup>(
    (id) => catalogRef.current.find((session) => session.id === id)?.title ?? null
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = snapshot;
    if (!enabled) return;
    send(depsRef.current, attentionNotifications(before, snapshot));
  }, [snapshot, enabled]);

  // An unattended agent run is reported once, by the runtime's verdict (`recentEnds`). Its effects
  // run first: a status arrives with the chat's end, which then must not post the run again.
  const ledger = useRef(newRunEndLedger());
  const { foreground, background } = agentRuns;
  useEffect(() => {
    if (!enabled || foreground === null) return;
    send(
      depsRef.current,
      takeRunEndNotifications(ledger.current, foreground.source, foreground.ends, sessionId)
    );
  }, [foreground, sessionId, enabled]);
  useEffect(() => {
    if (!enabled || background === null) return;
    send(
      depsRef.current,
      takeRunEndNotifications(ledger.current, "chat-space-background", background, sessionId)
    );
  }, [background, sessionId, enabled]);

  useEffect(() => {
    const before = previousActivity.current;
    previousActivity.current = activity;
    if (!enabled || before === activity) return;
    send(depsRef.current, [
      ...backgroundAskNotifications(before, activity, sessionId, titleRef.current),
      ...pullRequestNotifications(before, activity, sessionId, titleRef.current),
      ...runEndNotifications(before, activity, sessionId, titleRef.current).filter(
        (notification) =>
          notification.sessionId === null || !ledger.current.sessions.has(notification.sessionId)
      )
    ]);
  }, [activity, sessionId, enabled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const onBlur = (): void => {
      send(
        depsRef.current,
        attentionNotifications(EMPTY_ATTENTION_SNAPSHOT, current.current),
        false
      );
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [enabled]);
}
