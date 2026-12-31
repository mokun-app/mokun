/** A check that failed again after a run's fix: the run did not reach its goal, and its chat asks the user. */

import type { FailedCheck } from "../pull-request-care/pull-request-events.js";
import { tellPullRequestNews } from "../pull-request-care/pull-request-notice.js";
import type { AgentRunHub } from "./agent-run-hub.js";
import type { LaunchHost } from "./agent-run-start.js";

export function tellCheckStuck(
  ctx: Pick<LaunchHost, "runSessions" | "sessionHost">,
  hub: Pick<AgentRunHub, "ledger">,
  sessionId: string,
  pullRequest: number,
  checks: readonly FailedCheck[]
): void {
  const opened = ctx.runSessions.open(sessionId);
  // The user deleted the chat: there is nowhere left to ask.
  if (!opened) return;
  try {
    tellPullRequestNews(opened.deps.store, pullRequest, {
      kind: "check_stuck",
      checks: [...checks]
    });
    const scope = ctx.sessionHost.get(sessionId);
    if (scope) ctx.runSessions.save(scope);
  } finally {
    opened.release();
  }
  hub.ledger.update(sessionId, {
    status: "failed",
    endedAt: Date.now(),
    error: `check_failed_again:${checks.map((check) => check.name).join(", ")}`
  });
}
