/**
 * Notifications for settled unattended agent runs. The runtime lists them in the status
 * (`recentEnds`) and says for each whether it notifies (`notifies`: not quiet, not muted by the
 * agent's notify mode); this decides only which have not been seen yet. A run is seen by
 * `sessionId` + `endedAt`. The first status of a source (a runtime) is a baseline: runs that
 * ended before the client looked never notify.
 */

import { uiText } from "../i18n/ui-text.js";
import type { AttentionNotification } from "./attention-notifications.js";
import type { AgentRunEndView } from "./agent-run-facts.js";

/** The kinds of start a run end is reported for; any other start is a chat the person watched. */
export const UNATTENDED_TRIGGERS: ReadonlySet<string> = new Set(["schedule", "folder", "external"]);

export const runEndKey = (end: Pick<AgentRunEndView, "sessionId" | "endedAt">): string =>
  `${end.sessionId}\u0000${end.endedAt}`;

export interface RunEndLedger {
  /** Keys of runs already handled (notified or part of a baseline). */
  seen: Set<string>;
  /** Sources whose first status has been taken as the baseline. */
  baselined: Set<string>;
  /** Sessions known to be unattended agent runs: their chat's own end must not notify a second time. */
  sessions: Set<string>;
}

export const newRunEndLedger = (): RunEndLedger => ({
  seen: new Set(),
  baselined: new Set(),
  sessions: new Set()
});

/**
 * The notifications `ends` of one `source` add. Every end is remembered, so a run listed by two
 * statuses (the runtime in front and the background one) notifies once.
 */
export function takeRunEndNotifications(
  ledger: RunEndLedger,
  source: string,
  ends: readonly AgentRunEndView[],
  focusedSessionId: string | null
): AttentionNotification[] {
  const first = !ledger.baselined.has(source);
  ledger.baselined.add(source);
  const out: AttentionNotification[] = [];
  for (const end of ends) {
    ledger.sessions.add(end.sessionId);
    const key = runEndKey(end);
    if (ledger.seen.has(key)) continue;
    ledger.seen.add(key);
    if (first || !end.notifies) continue;
    out.push({
      id: `mokun.run.${end.sessionId}`,
      title: end.title,
      body: uiText(
        end.status === "completed"
          ? "app.domain.attention.responseReady"
          : "app.domain.attention.runFailed"
      ),
      sessionId: end.sessionId,
      event: end.status === "completed" ? "run_completed" : "run_failed",
      focused: end.sessionId === focusedSessionId
    });
  }
  return out;
}
