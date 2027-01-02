/**
 * OS notification routing — Swift `MokunUserNotification`. Three events
 * (`contracts/notification-levels.json`): a chat needs you (permission or
 * question), a run failed or stopped without finishing, a run finished. The
 * runtime setting `notificationLevel` (off / important / all) picks which
 * post; nothing posts while the window is focused AND the event's chat is the
 * focused one. Pure (the bridge delivers), never resolves a prompt itself.
 *
 * One runtime runs several chats. The focused chat's
 * prompts carry detail (`AttentionSnapshot`); every other live chat is known
 * only by its runtime `sessionActivity` row, so a background chat whose row
 * flips to an ask raises attention for that chat, and any chat's
 * generating → done edge posts its outcome.
 */

import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";

export interface AttentionSnapshot {
  permissionId: string | null;
  permissionTitle: string | null;
  userInputId: string | null;
  userInputQuestion: string | null;
  sessionId: string | null;
}

export const EMPTY_ATTENTION_SNAPSHOT: AttentionSnapshot = {
  permissionId: null,
  permissionTitle: null,
  userInputId: null,
  userInputQuestion: null,
  sessionId: null
};

export type NotificationLevel = "off" | "important" | "all";
export type NotificationEvent = "needs_you" | "run_failed" | "run_completed";

export const DEFAULT_NOTIFICATION_LEVEL: NotificationLevel = "all";

/** Runtime `AppSettings.notificationLevel`; anything else reads as the default. */
export function readNotificationLevel(value: unknown): NotificationLevel {
  return value === "off" || value === "important" || value === "all"
    ? value
    : DEFAULT_NOTIFICATION_LEVEL;
}

const IMPORTANCE: Record<NotificationEvent, "important" | "routine"> = {
  needs_you: "important",
  run_failed: "important",
  run_completed: "routine"
};

/** The contract's one decision: level × event × (app active, chat focused). */
export function shouldPostNotification(
  event: NotificationEvent,
  level: NotificationLevel,
  appActive: boolean,
  sessionFocused: boolean
): boolean {
  if (level === "off") return false;
  if (level === "important" && IMPORTANCE[event] !== "important") return false;
  return !(appActive && sessionFocused);
}

export interface AttentionNotification {
  /** Stable per prompt so a re-post replaces rather than stacks. */
  id: string;
  title: string;
  body: string;
  sessionId: string | null;
  event: NotificationEvent;
  /** The event belongs to the chat on screen. */
  focused: boolean;
}

/** Candidates the level and focus allow (the hook's last step). */
export function routeNotifications(
  candidates: readonly AttentionNotification[],
  level: NotificationLevel,
  appActive: boolean
): AttentionNotification[] {
  return candidates.filter((n) => shouldPostNotification(n.event, level, appActive, n.focused));
}

const BODY_LIMIT = 180;
const HITL_TITLE = uiText("app.domain.attention.needsYou");

export function truncateNotificationBody(text: string): string {
  const trimmed = text.trim();
  const chars = Array.from(trimmed);
  return chars.length > BODY_LIMIT ? `${chars.slice(0, BODY_LIMIT - 1).join("")}…` : trimmed;
}

/** The focused chat's prompts that are new in `next`. */
export function attentionNotifications(
  previous: AttentionSnapshot,
  next: AttentionSnapshot
): AttentionNotification[] {
  const result: AttentionNotification[] = [];
  const base = { sessionId: next.sessionId, event: "needs_you", focused: true } as const;
  if (next.permissionId && next.permissionId !== previous.permissionId) {
    result.push({
      ...base,
      id: `mokun.hitl.permission.${next.permissionId}`,
      title: HITL_TITLE,
      body: truncateNotificationBody(
        next.permissionTitle?.trim() || uiText("app.domain.attention.permission")
      )
    });
  }
  if (next.userInputId && next.userInputId !== previous.userInputId) {
    result.push({
      ...base,
      id: `mokun.hitl.input.${next.userInputId}`,
      title: HITL_TITLE,
      body: truncateNotificationBody(
        next.userInputQuestion?.trim() || uiText("app.domain.attention.waitingAnswer")
      )
    });
  }
  return result;
}

/** How a chat's last run ended (runtime `sessionActivity.outcome`). */
export type RunOutcome = "completed" | "blocked" | "failed" | "cancelled";

/** A pull request a chat looks after waits for the user (runtime `PullRequestWaits`). */
export interface PullRequestWaits {
  id: string;
  number: number;
  news: "ready" | "conflict" | "stuck";
  /** The checks that failed again after a fix. */
  checks?: string;
}

export function readPullRequestWaits(value: unknown): PullRequestWaits | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.number !== "number")
    return null;
  const { id, number, news, checks } = value;
  if (news !== "ready" && news !== "conflict" && news !== "stuck") return null;
  return { id, number, news, ...(typeof checks === "string" ? { checks } : {}) };
}

/** The activity fields this router reads (runtime `sessionActivity` rows). */
export interface ChatActivityFlags {
  generating: boolean;
  pendingPermission: boolean;
  pendingUserInput: boolean;
  phase?: string;
  error?: string | null;
  outcome?: RunOutcome;
  pullRequest?: PullRequestWaits;
}

export type ChatActivityByChat = Readonly<Record<string, ChatActivityFlags>>;

/** Display title of a chat, or null when the catalog does not know it yet. */
export type ChatTitleLookup = (sessionId: string) => string | null;

function chatLabel(sessionId: string, titleOf: ChatTitleLookup | undefined): string {
  return titleOf?.(sessionId)?.trim() || uiText("app.domain.attention.backgroundChat");
}

/**
 * Asks that newly appear in a background chat (every live chat except the
 * focused one, whose prompt goes through `attentionNotifications` with its
 * detail). Compared against an empty baseline it lists every waiting ask.
 */
export function backgroundAskNotifications(
  previous: ChatActivityByChat,
  next: ChatActivityByChat,
  focusedSessionId: string | null,
  titleOf?: ChatTitleLookup
): AttentionNotification[] {
  const result: AttentionNotification[] = [];
  for (const [sessionId, row] of Object.entries(next)) {
    if (sessionId === focusedSessionId) continue;
    const before = previous[sessionId];
    const base = { sessionId, event: "needs_you", focused: false, title: HITL_TITLE } as const;
    if (row.pendingPermission && before?.pendingPermission !== true) {
      result.push({
        ...base,
        id: `mokun.hitl.permission.chat.${sessionId}`,
        body: truncateNotificationBody(
          uiText("app.domain.attention.chatNeedsApproval", { chat: chatLabel(sessionId, titleOf) })
        )
      });
    }
    if (row.pendingUserInput && before?.pendingUserInput !== true) {
      result.push({
        ...base,
        id: `mokun.hitl.input.chat.${sessionId}`,
        body: truncateNotificationBody(
          uiText("app.domain.attention.chatWaitingAnswer", { chat: chatLabel(sessionId, titleOf) })
        )
      });
    }
  }
  return result;
}

/**
 * The event a settled row stands for (`outcomeEvents` in the contract). A row
 * that went away was released idle — failed and blocked chats stay live until
 * seen — so absence after generating is a completion.
 */
export function runEndEvent(next: ChatActivityFlags | undefined): NotificationEvent | null {
  if (!next) return "run_completed";
  const outcome = next.outcome ?? (next.phase === "failed" ? "failed" : "completed");
  if (outcome === "cancelled") return null;
  return outcome === "completed" ? "run_completed" : "run_failed";
}

/**
 * Swift `runEndActions`, per chat: the generating → done edge. Focus moving
 * between chats is not an edge — each row keeps its own flag.
 */
export function runEndNotifications(
  previous: ChatActivityByChat,
  next: ChatActivityByChat,
  focusedSessionId: string | null,
  titleOf?: ChatTitleLookup
): AttentionNotification[] {
  const result: AttentionNotification[] = [];
  for (const [sessionId, row] of Object.entries(previous)) {
    const after = next[sessionId];
    if (!row.generating || after?.generating === true) continue;
    const event = runEndEvent(after);
    if (!event) continue;
    const title = titleOf?.(sessionId)?.trim() || "Mokun";
    const body =
      event === "run_completed"
        ? uiText("app.domain.attention.responseReady")
        : after?.outcome === "blocked"
          ? uiText("app.domain.attention.stoppedEarly")
          : truncateNotificationBody(
              after?.error?.trim() || uiText("app.domain.attention.runFailed")
            );
    result.push({
      id: `mokun.run.${sessionId}`,
      title,
      body,
      sessionId,
      event,
      focused: sessionId === focusedSessionId
    });
  }
  return result;
}

const WAITS_TEXT = {
  ready: "app.domain.attention.pullRequestReady",
  conflict: "app.domain.attention.pullRequestConflict",
  stuck: "app.domain.attention.pullRequestStuck"
} as const;

/** Swift `pullRequestActions`: a pull request is ready to merge, or something about it needs the user. */
export function pullRequestNotifications(
  previous: ChatActivityByChat,
  next: ChatActivityByChat,
  focusedSessionId: string | null,
  titleOf?: ChatTitleLookup
): AttentionNotification[] {
  return Object.entries(next).flatMap(([sessionId, { pullRequest: waits }]) => {
    if (!waits || waits.id === previous[sessionId]?.pullRequest?.id) return [];
    const { number, checks = "" } = waits;
    return [
      {
        id: `mokun.pullRequest.${sessionId}`,
        title: titleOf?.(sessionId)?.trim() || "Mokun",
        body: truncateNotificationBody(uiText(WAITS_TEXT[waits.news], { number, checks })),
        sessionId,
        event: "needs_you" as const,
        focused: sessionId === focusedSessionId
      }
    ];
  });
}
