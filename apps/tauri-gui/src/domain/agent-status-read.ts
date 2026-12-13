/**
 * The `agentsStatus` scalar and `getAgentsStatus` result decoded tolerantly: who waits, the
 * agents of the visible scopes, trigger problems and the settled runs. Split from
 * `agents.ts`, which re-exports `readAgentsStatus`.
 */

import { readDryRunAsk } from "./agent-dry-run.js";
import { readPending } from "./agent-pending.js";
import { readDidNotRun, readRunEnds } from "./agent-run-facts.js";
import { readAgentTray } from "./agent-tray.js";
import {
  readDiagnostics,
  readNotifyMode,
  readTrust,
  text,
  EMPTY_AGENTS_STATUS,
  type AgentTrust,
  type AgentNextRunView,
  type AgentsStatusView,
  type AgentStatusEntryView,
  type AgentTriggerDiagnosticView,
  type AgentWaitingView
} from "./agents.js";
import { isRecord } from "./is-record.js";

function readStatusEntry(value: unknown): AgentStatusEntryView | null {
  if (!isRecord(value)) return null;
  const name = text(value.name);
  if (!name) return null;
  return {
    name,
    title: text(value.title) ?? name,
    projectId: typeof value.projectId === "string" ? value.projectId : "",
    ...(text(value.nextRunAt) ? { nextRunAt: value.nextRunAt as string } : {}),
    paused: value.paused === true,
    ...(readDiagnostics(value.diagnostics).length > 0
      ? { diagnostics: readDiagnostics(value.diagnostics) }
      : {}),
    ...(readTrust(value.trust) ? { trust: readTrust(value.trust) as AgentTrust } : {}),
    ...(readPending(value.pending).length > 0 ? { pending: readPending(value.pending) } : {}),
    ...(readNotifyMode(value.notifyMode) ? { notifyMode: readNotifyMode(value.notifyMode)! } : {}),
    ...(readDidNotRun(value.didNotRun) ? { didNotRun: readDidNotRun(value.didNotRun)! } : {})
  };
}

function readWaiting(value: unknown): AgentWaitingView | null {
  if (!isRecord(value)) return null;
  if (typeof value.sessionId !== "string" || typeof value.agent !== "string") return null;
  return {
    sessionId: value.sessionId,
    agent: value.agent,
    title: text(value.title) ?? value.agent,
    projectId: typeof value.projectId === "string" ? value.projectId : "",
    ...(text(value.toolName) ? { toolName: value.toolName as string } : {}),
    ...(text(value.toolLabel) ? { toolLabel: value.toolLabel as string } : {}),
    ...(text(value.reason) ? { reason: value.reason as string } : {}),
    ...(text(value.rememberRule) ? { rememberRule: value.rememberRule as string } : {}),
    ...(text(value.askId) ? { askId: value.askId as string } : {}),
    ...(readDryRunAsk(value.dryRun) ? { dryRun: readDryRunAsk(value.dryRun)! } : {})
  };
}

function readTriggerDiagnostic(value: unknown): AgentTriggerDiagnosticView | null {
  if (!isRecord(value)) return null;
  const agent = text(value.agent);
  const message = text(value.message);
  if (!agent || !message) return null;
  return {
    agent,
    title: text(value.title) ?? agent,
    projectId: typeof value.projectId === "string" ? value.projectId : "",
    message
  };
}

function readNextRun(value: unknown): AgentNextRunView | null {
  if (!isRecord(value) || typeof value.agent !== "string") return null;
  const nextRunAt = text(value.nextRunAt);
  if (!nextRunAt) return null;
  return {
    agent: value.agent,
    title: text(value.title) ?? value.agent,
    projectId: typeof value.projectId === "string" ? value.projectId : "",
    nextRunAt
  };
}

/** The `agentsStatus` state scalar (or a `getAgentsStatus` result); empty for anything else. */
export function readAgentsStatus(value: unknown): AgentsStatusView {
  if (!isRecord(value)) return EMPTY_AGENTS_STATUS;
  return {
    tray: readAgentTray(value.tray),
    waiting: (Array.isArray(value.waiting) ? value.waiting : [])
      .map(readWaiting)
      .filter((entry): entry is AgentWaitingView => entry !== null),
    nextRuns: (Array.isArray(value.nextRuns) ? value.nextRuns : [])
      .map(readNextRun)
      .filter((entry): entry is AgentNextRunView => entry !== null),
    unreadCount:
      typeof value.unreadCount === "number" && value.unreadCount > 0
        ? Math.floor(value.unreadCount)
        : 0,
    paused: value.paused === true,
    agents: (Array.isArray(value.agents) ? value.agents : [])
      .map(readStatusEntry)
      .filter((entry): entry is AgentStatusEntryView => entry !== null),
    keepAlive: value.keepAlive === true,
    triggerDiagnostics: (Array.isArray(value.triggerDiagnostics) ? value.triggerDiagnostics : [])
      .map(readTriggerDiagnostic)
      .filter((entry): entry is AgentTriggerDiagnosticView => entry !== null),
    ...(typeof value.workspace === "string" && value.workspace
      ? { workspace: value.workspace }
      : {}),
    recentEnds: readRunEnds(value.recentEnds)
  };
}
