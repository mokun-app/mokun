// ── Agent run admission ─────────────────────────────────────────────────────
// May a start go ahead: run policy, model lane, preflight.
import type { AgentProject } from "./agent-catalog.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { LaunchHost, AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { LedgerRun } from "./agent-run-ledger-doc.js";
import { agentRunHub } from "./agent-run-hub.js";
import { laneBook, laneFacts } from "./agent-run-lane.js";
import { decideRunStart, isUnattendedStart } from "./run-policy.js";
import { blockIfUntrusted, blockIfPreflightFails } from "./agent-preflight.js";

export const reservationKey = (home: AgentProject, entry: Pick<AgentCatalogEntry, "name">) =>
  `${home.root}\n${entry.name}`;

/** The run policy's verdict on the agent itself, counting a start that is still in its preflight as a running run. */
export function decideStart(
  ctx: LaunchHost,
  request: AgentRunRequest,
  home: AgentProject
): AgentRunStart | null {
  const { entry, kind } = request;
  const runs: LedgerRun[] = agentRunHub(ctx).ledger.runsOf(home.root, entry.name);
  if (laneBook(ctx).has(reservationKey(home, entry))) {
    runs.push({
      sessionId: `starting:${entry.name}`,
      agent: entry.name,
      projectRoot: home.root,
      trigger: kind,
      startedAt: Date.now(),
      status: "running"
    });
  }
  const decision = decideRunStart(kind, entry.name, runs);
  return decision.action === "wait"
    ? { status: "deferred", reason: decision.reason, blockedBy: decision.blockedBy }
    : null;
}

/** The run policy's verdict on the model endpoint: an unattended start waits while another run or chat holds it. */
export async function decideLane(
  ctx: LaunchHost,
  request: AgentRunRequest,
  key: string
): Promise<AgentRunStart | null> {
  const { entry, kind } = request;
  if (!isUnattendedStart(kind) || (entry.mode === "script" && entry.script)) return null;
  const lane = await laneFacts(ctx, { entry, key, ledger: agentRunHub(ctx).ledger });
  const decision = decideRunStart(kind, entry.name, [], lane);
  return decision.action === "wait"
    ? { status: "deferred", reason: decision.reason, blockedBy: decision.blockedBy }
    : null;
}

/**
 * Preflight of a start nobody watches, and of any start of a script (it has no
 * one to ask either, so the same grant check applies whoever started it); any
 * other outside start only needs trust. Null = go ahead.
 */
export function preflightGate(
  ctx: LaunchHost,
  request: AgentRunRequest,
  home: AgentProject
): Promise<AgentRunStart | null> | null {
  const { entry, kind } = request;
  if (!isUnattendedStart(kind) && entry.mode !== "script") {
    return kind === "external"
      ? Promise.resolve(blockIfUntrusted(ctx, { entry, home, kind }))
      : null;
  }
  return blockIfPreflightFails(ctx, {
    entry,
    home,
    kind,
    ...(request.scheduledFor ? { scheduledFor: request.scheduledFor } : {})
  });
}
