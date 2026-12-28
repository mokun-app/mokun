/**
 * Tells the terminal that a chat needs its person or is done. Which events count is the runtime's
 * `notificationLevel`, decided by the router every client shares; nothing is said about the chat
 * on screen while the terminal has the focus.
 */

import {
  EMPTY_ATTENTION_SNAPSHOT,
  attentionNotifications,
  backgroundAskNotifications,
  readNotificationLevel,
  routeNotifications,
  runEndNotifications,
  type AttentionNotification,
  type AttentionSnapshot
} from "../../tauri-gui/src/domain/attention-notifications.js";

import type { App } from "./app.js";
import { isRecord } from "./commands/values.js";
import { cleanText } from "./runtime/sanitize.js";

const BELL = "\u0007";
const FOCUS_IN = "\u001b[I";
const FOCUS_OUT = "\u001b[O";

/** The bell, and the desktop notification that iTerm2, Ghostty, WezTerm and kitty make of OSC 9. */
export function announcement(title: string, body: string, term = process.env.TERM): string {
  // The Linux console and `screen` print what they do not know.
  if (!term || /^(?:linux|screen|dumb)/.test(term)) return BELL;
  const text = cleanText(`${title}: ${body}`).replace(/\s+/g, " ");
  return `\u001b]9;${text}${BELL}${BELL}`;
}

function snapshot(app: App): AttentionSnapshot {
  const { pendingPermission: permission, pendingUserInput: input, focusedSessionId } = app.view();
  return {
    permissionId: permission?.toolCallId ?? null,
    permissionTitle: permission?.presentation.title ?? null,
    userInputId: input?.id ?? null,
    userInputQuestion: input?.question ?? null,
    sessionId: focusedSessionId
  };
}

export interface Notifier {
  /** Compares the chats with the last look. */
  sync(): void;
  /** Takes the terminal's focus reports out of the input; true when `data` was one. */
  focus(data: string): boolean;
}

export function createNotifier(app: App, write: (data: string) => void): Notifier {
  let focused = true;
  let before = snapshot(app);
  let activity = app.view().sessionActivity;

  const post = async (candidates: AttentionNotification[]): Promise<void> => {
    if (!app.notifyWanted || !candidates.length) return;
    const active = focused;
    const settings = await app.call("getSettings").catch(() => null);
    const level = readNotificationLevel(isRecord(settings) ? settings.notificationLevel : null);
    const first = routeNotifications(candidates, level, active)[0];
    if (first) write(announcement(first.title, first.body));
  };

  return {
    sync() {
      const next = snapshot(app);
      const rows = app.view().sessionActivity;
      // Another chat on screen: its waiting ask is in view, not news.
      const from = next.sessionId === before.sessionId ? before : next;
      const found = [
        ...attentionNotifications(from, next),
        ...backgroundAskNotifications(activity, rows, next.sessionId),
        ...runEndNotifications(activity, rows, next.sessionId)
      ];
      before = next;
      activity = rows;
      void post(found);
    },
    focus(data) {
      if (data !== FOCUS_IN && data !== FOCUS_OUT) return false;
      focused = data === FOCUS_IN;
      if (!focused) void post(attentionNotifications(EMPTY_ATTENTION_SNAPSHOT, snapshot(app)));
      return true;
    }
  };
}
