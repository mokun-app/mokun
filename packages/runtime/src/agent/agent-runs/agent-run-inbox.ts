// ── Run wire shapes ─────────────────────────────────────────────────────────
// Ledger runs as clients read them: one agent's history and the cross-agent
// inbox. Unread and problem are derived by the runtime's run policy, never stored.
import { isProblemRun, runNotifies } from "./run-policy.js";
import { unreadRuns } from "./agent-status-runs.js";
import type { AgentInboxFilter, AgentInboxRunWire, AgentRunWire } from "./agent-run-wire.js";

import type { RunHubHost } from "./agent-run-hub.js";

/** The run hub's host, plus the project the clients show. */
type RouteHost = RunHubHost & { focusedProjectRoot: () => string };
import { sharedAgentProject } from "./agent-catalog.js";
import { agentRunHub } from "./agent-run-hub.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { resolveAgentProject } from "./agent-catalog.js";

/** @provenance cap Rows one inbox answer carries when the client names no limit. */
const DEFAULT_INBOX_LIMIT = 100;
/** @provenance cap Most rows one inbox answer carries. */
const MAX_INBOX_LIMIT = 500;

export function runWire(run: LedgerRun): AgentRunWire {
  return {
    sessionId: run.sessionId,
    // Skipped and blocked records carry a synthetic id: there is no chat to open.
    hasChat: run.status !== "skipped" && run.status !== "blocked",
    agent: run.agent,
    trigger: run.trigger,
    startedAt: run.startedAt,
    status: run.status,
    notifies: runNotifies(run),
    ...(run.endedAt !== undefined ? { endedAt: run.endedAt } : {}),
    ...(run.openedAt !== undefined ? { openedAt: run.openedAt } : {}),
    ...(run.archived ? { archived: true } : {}),
    ...(run.scheduledFor ? { scheduledFor: run.scheduledFor } : {}),
    ...(run.error ? { error: run.error } : {}),
    ...(run.quiet ? { quiet: true } : {}),
    ...(run.skipCount && run.skipCount > 1 ? { skipCount: run.skipCount } : {}),
    ...(run.notifyMode ? { notifyMode: run.notifyMode } : {}),
    ...(run.problems ? { problems: run.problems } : {}),
    ...(run.deliveredFile ? { deliveredFile: run.deliveredFile } : {}),
    ...(run.deliveryError ? { deliveryError: run.deliveryError } : {}),
    ...(run.usedGrants && run.usedGrants.length > 0 ? { usedGrants: run.usedGrants } : {}),
    ...(run.dryRun ? { dryRun: true } : {}),
    ...(run.wouldDo && run.wouldDo.length > 0 ? { wouldDo: run.wouldDo } : {}),
    ...(run.neededGrants && run.neededGrants.length > 0 ? { neededGrants: run.neededGrants } : {})
  };
}

function inboxWire(ctx: RouteHost, run: LedgerRun, unread: boolean): AgentInboxRunWire {
  const { error, ...rest } = runWire(run);
  const reason = error ?? rest.deliveryError;
  const { title, projectId } = agentRunHub(ctx).describeRun(run.projectRoot, run.agent);
  return {
    ...rest,
    title,
    projectId,
    unread,
    problem: isProblemRun(run),
    ...(reason ? { reason } : {})
  };
}

const FILTERS: Record<AgentInboxFilter, (run: LedgerRun, unread: boolean) => boolean> = {
  all: () => true,
  unread: (_run, unread) => unread,
  problems: isProblemRun
};

/** Newest first by the time the run settled (else started). */
export function listInbox(
  ctx: RouteHost,
  params: { projectId?: string; filter: AgentInboxFilter; limit?: number }
): AgentInboxRunWire[] {
  const visible = params.projectId
    ? new Set([resolveAgentProject(ctx, params.projectId).root, sharedAgentProject(ctx).root])
    : undefined;
  const limit = Math.min(Math.max(params.limit ?? DEFAULT_INBOX_LIMIT, 1), MAX_INBOX_LIMIT);
  const keep = FILTERS[params.filter];
  const runs = agentRunHub(ctx).ledger.all();
  const unread = new Set(unreadRuns(runs).map((run) => run.sessionId));
  return runs
    .filter(
      (run) => keep(run, unread.has(run.sessionId)) && (!visible || visible.has(run.projectRoot))
    )
    .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))
    .slice(0, limit)
    .map((run) => inboxWire(ctx, run, unread.has(run.sessionId)));
}
